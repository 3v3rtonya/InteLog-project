"""
main.py - FastAPI application entry point
"""
import os
import asyncio
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware

from backend.config import settings
from backend.limiter import limiter
from backend.database import get_db_status
from backend.routers import auth, admin, supervisor, intern, notifications, geofence, lecturer, attendance, holidays, assess
from backend.routers import clock_attendance, weekly_summary
from backend.routers import coordinator
from backend.routers.admin import _build_intern_export_bytes
from backend.services.email_service import send_email_with_attachment

app = FastAPI(
    title="InteLog MIS API",
    description="Intern Management Information System — DeKUT",
    version="2.0.0",
    lifespan=lifespan,
)

app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

# CORS runs first (FastAPI applies middleware in reverse order of registration)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        settings.FRONTEND_URL,
        "http://localhost:5173",
        "http://localhost:5174",
    ],
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(SlowAPIMiddleware)

# Routers
app.include_router(auth.router)
app.include_router(admin.router)
app.include_router(supervisor.router)
app.include_router(intern.router)
app.include_router(notifications.router)
app.include_router(geofence.router)
app.include_router(lecturer.router)
app.include_router(attendance.router)
app.include_router(holidays.router)
app.include_router(assess.router)
app.include_router(clock_attendance.router)
app.include_router(weekly_summary.router)
app.include_router(coordinator.router)

# Static file serving
upload_dir = settings.UPLOAD_DIR
os.makedirs(upload_dir, exist_ok=True)
os.makedirs(os.path.join(upload_dir, "avatars"), exist_ok=True)
app.mount("/uploads", StaticFiles(directory=upload_dir), name="uploads")


@app.get("/health")
def health_check():
    db_status = get_db_status()
    if db_status["available"]:
        return {"status": "ok", "version": "2.0.0", "database": db_status}
    return {"status": "degraded", "version": "2.0.0", "database": db_status}


@app.get("/")
def root():
    return {"message": "InteLog MIS API", "docs": "/docs"}


# ── Weekly intern export email background job ─────────────────────────────────

def _seconds_until_next_monday_0700() -> float:
    """Return seconds until next Monday at 07:00 server local time."""
    from datetime import datetime, timedelta
    now = datetime.now()
    # days_ahead: 0 if today is Monday before 07:00, 7 if today is Monday past 07:00
    days_ahead = (0 - now.weekday()) % 7  # 0 if today is Monday
    if days_ahead == 0 and now.hour >= 7:
        days_ahead = 7  # already past 07:00 on Monday, wait for next week
    target = now.replace(hour=7, minute=0, second=0, microsecond=0) + timedelta(days=days_ahead)
    return max((target - now).total_seconds(), 0.0)


async def _send_weekly_intern_export_email():
    """
    Runs every Monday at 07:00 server time.
    Generates the intern Excel export and emails it to all admins and coordinators.
    """
    import logging
    from datetime import date
    from sqlalchemy.orm import Session
    from backend.database import SessionLocal
    from backend.models import User
    from backend.services.email_service import _wrap, _GREEN

    # Wait until the first Monday 07:00
    wait_secs = _seconds_until_next_monday_0700()
    await asyncio.sleep(wait_secs)

    while True:
        try:
            db: Session = SessionLocal()
            try:
                # Build Excel bytes
                xlsx_bytes = _build_intern_export_bytes(db)

                if not xlsx_bytes or len(xlsx_bytes) < 1000:
                    # Likely only header row — no linked interns, skip sending
                    logging.getLogger(__name__).info(
                        "Weekly intern export: no linked interns found, skipping email."
                    )
                else:
                    # Find all admins and coordinators
                    recipients = db.query(User).filter(
                        User.status == "active",
                        (User.role == "admin") | (User.is_coordinator == True),
                    ).all()

                    today = date.today()
                    filename = f"intelog_interns_{today}.xlsx"
                    subject = f"Weekly Intern Placement Report — {today}"

                    html_body = _wrap(f"""
                        <h2 style="color:{_GREEN};margin-top:0">Weekly Intern Placement Report</h2>
                        <p>Please find attached the weekly intern placement report for <strong>{today}</strong>.</p>
                        <p>This report lists all interns who have self-registered and linked with a supervisor,
                        sorted by county and area to assist with lecturer assignment planning.</p>
                        <p style="color:#555;font-size:13px">
                            This email is sent automatically every Monday at 07:00.
                        </p>
                    """)
                    text_body = (
                        f"Weekly Intern Placement Report — {today}\n\n"
                        f"Please find the attached Excel file listing all linked interns, "
                        f"sorted by county and area.\n\n"
                        f"This report is sent automatically every Monday at 07:00."
                    )

                    for recipient in recipients:
                        send_email_with_attachment(
                            to_email=recipient.email,
                            subject=subject,
                            html_body=html_body,
                            attachment_bytes=xlsx_bytes,
                            attachment_filename=filename,
                            text_body=text_body,
                        )

                    logging.getLogger(__name__).info(
                        "Weekly intern export email sent to %d recipients.", len(recipients)
                    )
            finally:
                db.close()

        except Exception as e:
            import logging as _logging
            _logging.getLogger(__name__).error("Weekly intern export email job error: %s", e)

        # Sleep for 7 days until next Monday
        await asyncio.sleep(7 * 24 * 3600)


# ── 48-hour absence flagging background job ───────────────────────────────────

async def _flag_unexplained_absences():
    """
    Runs every 6 hours. Finds interns with no log AND no absence
    for working days that are past the 48-hour grace window,
    and sends a notification to intern + supervisor + lecturer.
    """
    from datetime import date, timedelta
    from sqlalchemy.orm import Session
    from backend.database import SessionLocal
    from backend.models import User, LogbookEntry, AbsenceRequest, Notification, LecturerInternAssignment
    from backend.routers.attendance import _is_non_working, _get_holiday_dates

    while True:
        try:
            await asyncio.sleep(6 * 3600)  # run every 6 hours
            db: Session = SessionLocal()
            today = date.today()
            grace_cutoff = today - timedelta(hours=48)

            active_interns = db.query(User).filter(
                User.role == "intern",
                User.status == "active",
                User.attachment_start.isnot(None),
                User.attachment_end.isnot(None),
                User.attachment_start <= today,
                User.attachment_end >= today,
            ).all()

            for intern in active_interns:
                holiday_dates = _get_holiday_dates(db, today.year)
                # Check the last 3 working days (covers 48h window)
                check_date = today - timedelta(days=1)
                for _ in range(5):
                    if check_date < intern.attachment_start:
                        break
                    if _is_non_working(check_date, holiday_dates):
                        check_date -= timedelta(days=1)
                        continue
                    if check_date > grace_cutoff:
                        check_date -= timedelta(days=1)
                        continue

                    # Working day, past grace window — check for log or absence
                    has_log = db.query(LogbookEntry).filter(
                        LogbookEntry.intern_id == intern.id,
                        LogbookEntry.entry_date == check_date,
                    ).first()
                    has_absence = db.query(AbsenceRequest).filter(
                        AbsenceRequest.intern_id == intern.id,
                        AbsenceRequest.date == check_date,
                    ).first()

                    if not has_log and not has_absence:
                        # Check we haven't already notified for this day
                        already = db.query(Notification).filter(
                            Notification.user_id == intern.id,
                            Notification.type == "unexplained_absence",
                            Notification.body.contains(str(check_date)),
                        ).first()
                        if not already:
                            msg = (
                                f"No logbook entry or absence request was found for "
                                f"{check_date} (a working day). Please submit your logbook "
                                f"entry or an absence request as soon as possible."
                            )
                            db.add(Notification(
                                user_id=intern.id, type="unexplained_absence",
                                title=f"Missing Log — {check_date}",
                                body=msg,
                            ))
                            if intern.supervisor_id:
                                db.add(Notification(
                                    user_id=intern.supervisor_id, type="unexplained_absence",
                                    title=f"Intern Missing Log — {intern.full_name} ({check_date})",
                                    body=f"{intern.full_name} has no logbook entry or absence "
                                         f"request for {check_date}.",
                                ))
                            assignment = db.query(LecturerInternAssignment).filter(
                                LecturerInternAssignment.intern_id == intern.id
                            ).first()
                            if assignment:
                                db.add(Notification(
                                    user_id=assignment.lecturer_id, type="unexplained_absence",
                                    title=f"Intern Missing Log — {intern.full_name} ({check_date})",
                                    body=f"{intern.full_name} ({intern.department}) has no logbook "
                                         f"entry or absence request for {check_date}.",
                                ))

                    check_date -= timedelta(days=1)

            db.commit()
            db.close()
        except Exception as e:
            import logging
            logging.getLogger(__name__).error("Absence flagging job error: %s", e)


# ── Timing helpers for daily scheduled tasks ──────────────────────────────────

def _seconds_until_today_1830() -> float:
    """Return seconds until the next 18:30 (today if not yet passed, else tomorrow)."""
    from datetime import datetime, timedelta
    now = datetime.now()
    target = now.replace(hour=18, minute=30, second=0, microsecond=0)
    if now >= target:
        target += timedelta(days=1)
    return max((target - now).total_seconds(), 0.0)


def _seconds_until_today_1900() -> float:
    """Return seconds until the next 19:00 (today if not yet passed, else tomorrow)."""
    from datetime import datetime, timedelta
    now = datetime.now()
    target = now.replace(hour=19, minute=0, second=0, microsecond=0)
    if now >= target:
        target += timedelta(days=1)
    return max((target - now).total_seconds(), 0.0)


def _seconds_until_daily_0800() -> float:
    """Return seconds until the next 08:00 (today if not yet passed, else tomorrow)."""
    from datetime import datetime, timedelta
    now = datetime.now()
    target = now.replace(hour=8, minute=0, second=0, microsecond=0)
    if now >= target:
        target += timedelta(days=1)
    return max((target - now).total_seconds(), 0.0)


# ── Feature 2 — 18:30 clock-out reminder ─────────────────────────────────────

async def _send_clockout_reminder():
    """
    Runs daily at 18:30. For every intern with a clock-in today and no clock-out,
    sends an in-app Notification and an email reminder.
    """
    import logging
    from datetime import date
    from sqlalchemy.orm import Session
    from backend.database import SessionLocal
    from backend.models import User, AttendanceRecord, Notification
    from backend.services.email_service import send_email

    await asyncio.sleep(_seconds_until_today_1830())

    while True:
        try:
            db: Session = SessionLocal()
            today = date.today()
            try:
                records = (
                    db.query(AttendanceRecord)
                    .filter(
                        AttendanceRecord.date == today,
                        AttendanceRecord.clock_in_time.isnot(None),
                        AttendanceRecord.clock_out_time.is_(None),
                    )
                    .all()
                )
                for record in records:
                    intern = db.query(User).filter(User.id == record.intern_id).first()
                    if not intern:
                        continue
                    db.add(Notification(
                        user_id=intern.id,
                        type="clock_out_reminder",
                        title="Clock-Out Reminder",
                        body="Don't forget to clock out before 7:00 PM.",
                    ))
                    send_email(
                        to_email=intern.email,
                        subject="Clock-Out Reminder",
                        html_body="<p>Don't forget to clock out before 7:00 PM. Your attendance will be auto-recorded at 19:00 if you do not clock out manually.</p>",
                        text_body="Don't forget to clock out before 7:00 PM. Your attendance will be auto-recorded at 19:00 if you do not clock out manually.",
                    )
                db.commit()
                logging.getLogger(__name__).info(
                    "Clock-out reminder sent to %d interns.", len(records)
                )
            finally:
                db.close()
        except Exception as e:
            import logging as _logging
            _logging.getLogger(__name__).error("Clock-out reminder job error: %s", e)

        await asyncio.sleep(24 * 3600)


# ── Feature 2 — 19:00 auto clock-out ─────────────────────────────────────────

async def _auto_clock_out():
    """
    Runs daily at 19:00. For every intern still not clocked out,
    sets clock_out_time to 19:00 UTC and sends a notification + email.
    """
    import logging
    from datetime import date, datetime, timezone
    from sqlalchemy.orm import Session
    from backend.database import SessionLocal
    from backend.models import User, AttendanceRecord, Notification
    from backend.services.email_service import send_email

    await asyncio.sleep(_seconds_until_today_1900())

    while True:
        try:
            db: Session = SessionLocal()
            today = date.today()
            try:
                records = (
                    db.query(AttendanceRecord)
                    .filter(
                        AttendanceRecord.date == today,
                        AttendanceRecord.clock_in_time.isnot(None),
                        AttendanceRecord.clock_out_time.is_(None),
                    )
                    .all()
                )
                for record in records:
                    intern = db.query(User).filter(User.id == record.intern_id).first()
                    if not intern:
                        continue
                    record.clock_out_time = datetime(
                        today.year, today.month, today.day, 19, 0, 0,
                        tzinfo=timezone.utc,
                    )
                    db.add(Notification(
                        user_id=intern.id,
                        type="auto_clock_out",
                        title="Auto Clock-Out",
                        body="You have been automatically clocked out at 7:00 PM.",
                    ))
                    send_email(
                        to_email=intern.email,
                        subject="Auto Clock-Out Recorded",
                        html_body="<p>You were automatically clocked out at 7:00 PM today. If this is incorrect, please contact your supervisor.</p>",
                        text_body="You were automatically clocked out at 7:00 PM today. If this is incorrect, please contact your supervisor.",
                    )
                db.commit()
                logging.getLogger(__name__).info(
                    "Auto clock-out applied to %d interns.", len(records)
                )
            finally:
                db.close()
        except Exception as e:
            import logging as _logging
            _logging.getLogger(__name__).error("Auto clock-out job error: %s", e)

        await asyncio.sleep(24 * 3600)


# ── Feature 9 — Attachment period end summary ────────────────────────────────

async def _send_attachment_end_summary():
    """
    Runs daily at 08:00. For every intern whose attachment_end == today,
    computes a summary and sends a notification + email to intern and assigned lecturer.
    """
    import logging
    from datetime import date
    from sqlalchemy import func
    from sqlalchemy.orm import Session
    from backend.database import SessionLocal
    from backend.models import (
        User, LogbookEntry, AttendanceRecord, WeeklySummary,
        Notification, LecturerInternAssignment,
    )
    from backend.services.email_service import send_email

    await asyncio.sleep(_seconds_until_daily_0800())

    while True:
        try:
            db: Session = SessionLocal()
            today = date.today()
            try:
                finishing_interns = db.query(User).filter(
                    User.role == "intern",
                    User.attachment_end == today,
                ).all()

                for intern in finishing_interns:
                    total_logs = db.query(LogbookEntry).filter(
                        LogbookEntry.intern_id == intern.id
                    ).count()
                    total_approved = db.query(LogbookEntry).filter(
                        LogbookEntry.intern_id == intern.id,
                        LogbookEntry.status == "approved",
                    ).count()
                    attendance_days = db.query(AttendanceRecord).filter(
                        AttendanceRecord.intern_id == intern.id,
                        AttendanceRecord.clock_in_time.isnot(None),
                    ).count()
                    avg_grade_row = db.query(func.avg(WeeklySummary.supervisor_grade)).filter(
                        WeeklySummary.intern_id == intern.id,
                        WeeklySummary.status == "approved",
                        WeeklySummary.supervisor_grade.isnot(None),
                    ).scalar()
                    avg_grade = float(avg_grade_row) if avg_grade_row is not None else None

                    grade_str = f"{avg_grade:.1f}" if avg_grade is not None else "N/A"
                    summary_body = (
                        f"Your attachment period has ended. Summary: {total_logs} logs submitted, "
                        f"{total_approved} approved, {attendance_days} attendance days, "
                        f"average weekly grade: {grade_str}."
                    )

                    # Notify intern
                    db.add(Notification(
                        user_id=intern.id,
                        type="attachment_end_summary",
                        title="Attachment Period Complete",
                        body=summary_body,
                    ))
                    send_email(
                        to_email=intern.email,
                        subject="Your Attachment Period Has Ended",
                        html_body=f"<p>{summary_body}</p>",
                        text_body=summary_body,
                    )

                    # Notify assigned lecturer if any
                    assignment = db.query(LecturerInternAssignment).filter(
                        LecturerInternAssignment.intern_id == intern.id
                    ).first()
                    if assignment:
                        lecturer_body = (
                            f"Intern {intern.full_name}'s attachment period has ended. "
                            f"Summary: {total_logs} logs submitted, {total_approved} approved, "
                            f"{attendance_days} attendance days, average weekly grade: {grade_str}."
                        )
                        lecturer = db.query(User).filter(User.id == assignment.lecturer_id).first()
                        db.add(Notification(
                            user_id=assignment.lecturer_id,
                            type="attachment_end_summary",
                            title="Attachment Period Complete",
                            body=lecturer_body,
                        ))
                        if lecturer:
                            send_email(
                                to_email=lecturer.email,
                                subject=f"Attachment Period Complete — {intern.full_name}",
                                html_body=f"<p>{lecturer_body}</p>",
                                text_body=lecturer_body,
                            )

                db.commit()
                logging.getLogger(__name__).info(
                    "Attachment end summary sent for %d interns.", len(finishing_interns)
                )
            finally:
                db.close()
        except Exception as e:
            import logging as _logging
            _logging.getLogger(__name__).error("Attachment end summary job error: %s", e)

        await asyncio.sleep(24 * 3600)


from contextlib import asynccontextmanager

@asynccontextmanager
async def lifespan(app: FastAPI):
    asyncio.create_task(_send_weekly_intern_export_email())
    asyncio.create_task(_flag_unexplained_absences())
    asyncio.create_task(_send_clockout_reminder())
    asyncio.create_task(_auto_clock_out())
    asyncio.create_task(_send_attachment_end_summary())
    yield
