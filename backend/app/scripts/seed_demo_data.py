import sys
import os

sys.path.append(os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))

from sqlalchemy.orm import Session
from datetime import datetime, timedelta

from app.database import SessionLocal, engine, Base
from app.models.user import User
from app.models.recruiter import RecruiterProfile
from app.models.applicant import ApplicantProfile
from app.models.job import Job
from app.models.application import Application
from app.models.interview import Interview
from app.utils.security import hash_password

def clear_demo_data(db: Session):
    print("Clearing old demo data...")
    test_emails = ["admin@test.com", "recruiter@test.com", "applicant@test.com"]
    for email in test_emails:
        user = db.query(User).filter(User.email == email).first()
        if user:
            # Delete references manually
            if user.role == "recruiter":
                rp = db.query(RecruiterProfile).filter(RecruiterProfile.user_id == user.user_id).first()
                if rp:
                    jobs = db.query(Job).filter(Job.recruiter_id == rp.recruiter_id).all()
                    for job in jobs:
                        apps = db.query(Application).filter(Application.job_id == job.job_id).all()
                        for app in apps:
                            db.query(Interview).filter(Interview.application_id == app.application_id).delete()
                            db.delete(app)
                    db.query(Job).filter(Job.recruiter_id == rp.recruiter_id).delete()
                    db.delete(rp)
            elif user.role == "applicant":
                ap = db.query(ApplicantProfile).filter(ApplicantProfile.user_id == user.user_id).first()
                if ap:
                    apps = db.query(Application).filter(Application.applicant_id == ap.applicant_id).all()
                    for app in apps:
                        db.query(Interview).filter(Interview.application_id == app.application_id).delete()
                        db.delete(app)
                    db.delete(ap)
            db.delete(user)
    db.commit()

def seed_demo_data():
    db = SessionLocal()
    try:
        clear_demo_data(db)

        print("Creating demo users...")
        pw_hash = hash_password("123456")

        # Admin
        admin_user = User(name="Test Admin", email="admin@test.com", password=pw_hash, role="superadmin", email_verified=True)
        # Recruiter
        rec_user = User(name="Test Recruiter", email="recruiter@test.com", password=pw_hash, role="recruiter", email_verified=True)
        # Applicant
        app_user = User(name="Test Applicant", email="applicant@test.com", password=pw_hash, role="applicant", email_verified=True)
        
        db.add_all([admin_user, rec_user, app_user])
        db.commit()

        # Profiles
        rec_profile = RecruiterProfile(
            user_id=rec_user.user_id,
            company_name="Demo Corp",
            company_email="hr@democorp.test",
            company_size="10-50",
            verification_status=1
        )
        app_profile = ApplicantProfile(
            user_id=app_user.user_id,
            resume_url="http://example.com/demo_resume.pdf",
            skills="Python, React, FastAPI",
            experience="2 Years"
        )
        db.add_all([rec_profile, app_profile])
        db.commit()
        db.refresh(rec_profile)
        db.refresh(app_profile)

        # Jobs
        print("Creating jobs...")
        job1 = Job(
            recruiter_id=rec_profile.recruiter_id,
            title="Senior Software Engineer",
            description="Looking for a Python/React expert.",
            required_skills="Python, React",
            location="Remote",
            job_type="Full-time",
            status=1
        )
        job2 = Job(
            recruiter_id=rec_profile.recruiter_id,
            title="Frontend Developer",
            description="React specialist needed.",
            required_skills="React, JavaScript",
            location="Remote",
            job_type="Contract",
            status=1
        )
        job3 = Job(
            recruiter_id=rec_profile.recruiter_id,
            title="Backend Dev (Pending)",
            description="FastAPI needed.",
            required_skills="Python, FastAPI",
            location="Remote",
            job_type="Full-time",
            status=0
        )
        db.add_all([job1, job2, job3])
        db.commit()
        db.refresh(job1)
        db.refresh(job2)
        db.refresh(job3)

        # Applications
        print("Creating applications...")
        # App 1: Pending (no ATS check yet)
        app1 = Application(job_id=job1.job_id, applicant_id=app_profile.applicant_id, status="Pending")
        # App 2: ATS Passed
        app2 = Application(job_id=job2.job_id, applicant_id=app_profile.applicant_id, status="ATS Passed", ats_score=85, eligibility_status=1)
        
        db.add_all([app1, app2])
        db.commit()

        print("Demo seeding complete!")
        print("-" * 40)
        print("Login credentials:")
        print("Applicant: applicant@test.com / 123456")
        print("Recruiter: recruiter@test.com / 123456")
        print("Admin: admin@test.com / 123456")
        print("-" * 40)

    except Exception as e:
        print(f"Error seeding data: {e}")
        db.rollback()
    finally:
        db.close()

if __name__ == "__main__":
    seed_demo_data()
