from pydantic import BaseModel
from typing import Optional, List


class RecruiterDecisionRequest(BaseModel):
    decision: str  # "interview" or "reject"


class InterviewScheduleRequest(BaseModel):
    scheduled_time: str              # e.g. "2026-04-10 14:30"
    notes: Optional[str] = None      # optional pre-interview notes


class InterviewScheduleResponse(BaseModel):
    interview_id: int
    meeting_link: str
    scheduled_time: str
    questions_generated: int         # how many questions were generated


class InterviewResultRequest(BaseModel):
    decision: str        # "selected" or "rejected"
    notes: Optional[str] = None


class InterviewQuestionsResponse(BaseModel):
    """Recruiter fetches the generated interview questions for a candidate."""
    interview_id: int
    application_id: int
    applicant_name: str
    job_title: str
    meeting_link: str
    scheduled_time: str
    questions: List[str]
    notes: Optional[str] = None

class RecruiterScheduleRequest(BaseModel):
    application_id: int
    scheduled_time: str
    notes: Optional[str] = None

class RecruiterResultRequest(BaseModel):
    application_id: int
    decision: str
    feedback: Optional[str] = None

class RecruiterRescheduleRequest(BaseModel):
    application_id: int
    expected_interview_id: int
    expected_scheduled_time: str
    scheduled_time: str
