-- ════════════════════════════════════════════════════════════════════════════
-- NextGenRecruit — Database Index Migration (ACTION 2.2)
-- ════════════════════════════════════════════════════════════════════════════
--
-- PURPOSE: Add missing indexes to improve query performance on high-traffic
--          foreign key columns and frequently filtered fields.
--
-- IMPACT:  Reduces full table scans on common dashboard, exam, and behavioral
--          queries from O(n) to O(log n).
--
-- USAGE:
--   Run this script once against both databases:
--     mysql -u root -p hiringdatabase < add_indexes.sql
--     mysql -u root -p examdatabase  < add_indexes.sql
--
--   It is safe to re-run — each statement uses IF NOT EXISTS logic.
--
-- ════════════════════════════════════════════════════════════════════════════

-- ── hiringdatabase indexes ──────────────────────────────────────────────────

USE hiringdatabase;

-- applications table
ALTER TABLE applications
    ADD INDEX IF NOT EXISTS idx_app_applicant_id (applicant_id),
    ADD INDEX IF NOT EXISTS idx_app_job_id (job_id),
    ADD INDEX IF NOT EXISTS idx_app_eligibility (eligibility_status);

-- exam_sessions table
ALTER TABLE exam_sessions
    ADD INDEX IF NOT EXISTS idx_session_application_id (application_id),
    ADD INDEX IF NOT EXISTS idx_session_status (status);

-- exam_results table
ALTER TABLE exam_results
    ADD INDEX IF NOT EXISTS idx_result_exam_id (exam_id),
    ADD INDEX IF NOT EXISTS idx_result_shortlisted (shortlisted);

-- exam_logs table
ALTER TABLE exam_logs
    ADD INDEX IF NOT EXISTS idx_examlog_exam_id (exam_id),
    ADD INDEX IF NOT EXISTS idx_examlog_violation (exam_id, violation_flag);

-- interviews table
ALTER TABLE interviews
    ADD INDEX IF NOT EXISTS idx_interview_application_id (application_id),
    ADD INDEX IF NOT EXISTS idx_interview_status (status);

-- notifications table
ALTER TABLE notifications
    ADD INDEX IF NOT EXISTS idx_notification_user_id (user_id),
    ADD INDEX IF NOT EXISTS idx_notification_read (user_id, is_read);

-- audit_logs table
ALTER TABLE audit_logs
    ADD INDEX IF NOT EXISTS idx_audit_application_id (application_id);

-- jobs table
ALTER TABLE jobs
    ADD INDEX IF NOT EXISTS idx_job_recruiter_id (recruiter_id),
    ADD INDEX IF NOT EXISTS idx_job_status (status);

-- ── examdatabase indexes ─────────────────────────────────────────────────────

USE examdatabase;

-- question_bank table
ALTER TABLE question_bank
    ADD INDEX IF NOT EXISTS idx_qb_skill_tag (skill_tag),
    ADD INDEX IF NOT EXISTS idx_qb_difficulty (difficulty_level),
    ADD INDEX IF NOT EXISTS idx_qb_approved (is_approved);

-- exam_behavioral_metrics table (if exists)
-- ALTER TABLE exam_behavioral_metrics
--     ADD INDEX IF NOT EXISTS idx_behavioral_exam_id (exam_id),
--     ADD INDEX IF NOT EXISTS idx_behavioral_user_id (user_id);

-- coding_submissions table (if exists in exam db)
-- ALTER TABLE coding_submissions
--     ADD INDEX IF NOT EXISTS idx_coding_sub_user_id (user_id),
--     ADD INDEX IF NOT EXISTS idx_coding_sub_exam_id (exam_id);

-- ════════════════════════════════════════════════════════════════════════════
-- Verification — confirm indexes were added
-- ════════════════════════════════════════════════════════════════════════════
-- SHOW INDEX FROM applications;
-- SHOW INDEX FROM exam_sessions;
-- SHOW INDEX FROM exam_results;
