import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyInterviewRecord,
  getDisplayRejectionReason,
  hasEvaluatedAtsScore,
  isAppliedJobId,
  isDateOnlyExpired,
  isRiskRejectionStage,
  isSafeMeetingUrl,
  parseApplicantApplicationsResponse,
  parseApplicantDashboardResponse,
  parseApplicantInterviewsResponse,
  parseApplicantProfileResponse,
  parseApprovedJobsResponse,
  parseRejectionFeedbackResponse,
  parseSkillsCsv,
  RISK_WITHHELD_NOTICE,
  serializeSkillsCsv,
} from '../src/types/applicant.ts';
import { calculateRealProfileCompletion } from '../src/utils/profileCompletion.ts';
import { getStatusTextClass } from '../src/components/applicant/statusTone.ts';

describe('types/applicant runtime validation', () => {
  it('validates dashboard responses and rejects malformed payloads', () => {
    const valid = parseApplicantDashboardResponse({
      success: true,
      data: {
        available_jobs: 3,
        applications_submitted: 2,
        shortlisted: 1,
        interviews_scheduled: 1,
        selected: 0,
        rejected: 0,
        application_status_chart: [{ status: 'Shortlisted', count: 1 }],
        exam_scores_chart: [78.5],
      },
    });
    assert.equal(valid?.available_jobs, 3);
    assert.equal(parseApplicantDashboardResponse({ success: true, data: { available_jobs: -1 } }), null);
    assert.equal(parseApplicantDashboardResponse({ success: false, data: {} }), null);
  });

  it('handles null profile vs populated profile', () => {
    assert.deepEqual(parseApplicantProfileResponse({ success: true, data: null }), { profile: null });
    const prof = parseApplicantProfileResponse({
      success: true,
      data: {
        applicant_id: 7,
        education: 'B.Tech',
        skills: 'React, TypeScript',
        certifications: null,
        experience: '2 years',
        resume_path: 'storage/resumes/7_resume.pdf',
      },
    });
    assert.equal(prof?.profile?.applicant_id, 7);
    assert.equal(parseApplicantProfileResponse({ success: true, data: { applicant_id: 0 } }), null);

    // Legacy nullable education/experience load safely without fabricating values
    const legacy = parseApplicantProfileResponse({
      success: true,
      data: {
        applicant_id: 8,
        education: null,
        skills: 'Python',
        certifications: null,
        experience: null,
        resume_path: null,
      },
    });
    assert.equal(legacy?.profile?.education, null);
    assert.equal(legacy?.profile?.experience, null);
    const completion = calculateRealProfileCompletion(
      { name: 'Legacy', email: 'leg@example.test' },
      legacy?.profile ?? null
    );
    assert.equal(completion.missingFields.includes('Education'), true);
    assert.equal(completion.missingFields.includes('Experience'), true);
  });

  it('validates jobs, applications, interviews, and rejection feedback', () => {
    const jobs = parseApprovedJobsResponse({
      success: true,
      data: [
        {
          job_id: 1,
          title: 'Engineer',
          company: 'Acme',
          description: 'Build APIs',
          required_skills: 'Python, FastAPI',
          required_skill_level: 'Intermediate',
          experience_required: '2 years',
          salary: null,
          location: 'Remote',
          job_type: 'Full-time',
          last_date: '2026-12-31',
          created_at: '2026-12-01 09:00:00',
        },
      ],
    });
    assert.equal(jobs?.length, 1);
    const nullableExpJobs = parseApprovedJobsResponse({
      success: true,
      data: [
        {
          job_id: 2,
          title: 'Legacy Role',
          company: 'Acme',
          description: 'Build systems',
          required_skills: 'SQL',
          required_skill_level: null,
          experience_required: null,
          salary: null,
          location: null,
          job_type: null,
          last_date: null,
          created_at: null,
        },
      ],
    });
    assert.equal(nullableExpJobs?.[0].experience_required, null);
    assert.equal(parseApprovedJobsResponse({ success: true, data: [{ job_id: 'bad' }] }), null);

    const apps = parseApplicantApplicationsResponse({
      success: true,
      data: [
        {
          application_id: 10,
          job_id: 1,
          job_title: 'Engineer',
          company: 'Acme',
          ats_score: 0,
          eligibility_status: 0,
          exam_score: null,
          status: 'Pending',
          shortlisted: false,
          interview_scheduled: false,
          rejection_reason: null,
          has_rejection_feedback: false,
          rejection_stage: null,
          applied_at: '2026-12-05 10:00:00',
        },
      ],
    });
    assert.equal(apps?.[0].job_id, 1);
    assert.equal(apps?.[0].eligibility_status, 0);
    assert.equal(hasEvaluatedAtsScore(apps[0]), false);
    assert.equal(hasEvaluatedAtsScore({ eligibility_status: 2 }), true);
    assert.equal(isAppliedJobId(apps, 1), true);
    assert.equal(isAppliedJobId(apps, 2), false);

    const ivs = parseApplicantInterviewsResponse({
      success: true,
      data: [
        {
          application_id: 10,
          interview_id: 5,
          job_title: 'Engineer',
          company_name: 'Acme',
          scheduled_time: '2026-12-25 14:30:00',
          meeting_link: 'https://meet.jit.si/synthetic-room',
          status: 'scheduled',
          decision: null,
        },
      ],
    });
    assert.equal(ivs?.length, 1);
    assert.equal(ivs?.[0].decision, null);
    const ivsFinalized = parseApplicantInterviewsResponse({
      success: true,
      data: [
        {
          application_id: 10,
          interview_id: 6,
          job_title: 'Engineer',
          company_name: 'Acme',
          scheduled_time: '2026-12-25 14:30:00',
          meeting_link: 'https://meet.jit.si/synthetic-room',
          status: 'scheduled',
          decision: 'selected',
        },
      ],
    });
    assert.equal(ivsFinalized?.[0].decision, 'selected');
    assert.equal(
      parseApplicantInterviewsResponse({
        success: true,
        data: [
          {
            application_id: 10,
            interview_id: 7,
            job_title: 'Engineer',
            company_name: 'Acme',
            scheduled_time: '2026-12-25 14:30:00',
            meeting_link: 'https://meet.jit.si/synthetic-room',
            status: 'scheduled',
            decision: 123,
          },
        ],
      }),
      null
    );

    const fb = parseRejectionFeedbackResponse({
      success: true,
      data: {
        application_id: 10,
        job_title: 'Engineer',
        company: 'Acme',
        required_skills: ['Python'],
        ats_score: 45,
        exam_score: null,
        eligibility_status: 2,
        applied_at: '2026-12-05 10:00:00',
        rejection_explanation: {
          rejection_stage: 'ATS',
          main_reason: 'Below threshold',
          detailed_reason: 'Skill gap',
          missing_skills: ['Docker'],
          weak_areas: [],
          improvement_suggestions: ['Learn Docker'],
          learning_roadmap: ['Step 1'],
          resume_suggestions: ['Add projects'],
          reapply_advice: 'Try later',
          candidate_friendly_message: 'Keep growing',
        },
      },
    });
    assert.equal(fb?.exam_score, null);
    assert.equal(parseRejectionFeedbackResponse({ success: true, data: {} }), null);
  });
});

describe('utils/profileCompletion shared calculation', () => {
  it('computes 6 required items identically, ignores whitespace, excludes optional certifications', () => {
    const user = { name: 'Alice', email: 'alice@example.com' };
    assert.equal(calculateRealProfileCompletion(user, null).percent, Math.round((2 / 6) * 100));

    const wsOnly = {
      applicant_id: 1,
      education: '   ',
      experience: '\t',
      skills: ' , , ',
      certifications: 'AWS Solutions Architect',
      resume_path: '   ',
    };
    const resWs = calculateRealProfileCompletion(user, wsOnly);
    assert.equal(resWs.completedCount, 2);
    assert.equal(resWs.totalCount, 6);

    const complete = {
      applicant_id: 1,
      education: 'B.Tech',
      experience: '2 years',
      skills: 'React, FastAPI',
      certifications: null,
      resume_path: 'storage/resumes/1_resume.pdf',
    };
    const resComplete = calculateRealProfileCompletion(user, complete);
    assert.equal(resComplete.percent, 100);
    assert.deepEqual(resComplete.missingFields, []);
  });
});

describe('applicant pure helpers', () => {
  it('serializes and deduplicates skills CSV cleanly', () => {
    assert.deepEqual(parseSkillsCsv(' React, fastapi , react , , TypeScript '), [
      'React',
      'fastapi',
      'TypeScript',
    ]);
    assert.equal(serializeSkillsCsv(['React', 'react', 'Node.js']), 'React, Node.js');
  });

  it('handles date-only deadlines without timezone shifts', () => {
    assert.equal(isDateOnlyExpired('2026-12-20', '2026-12-21'), true);
    assert.equal(isDateOnlyExpired('2026-12-21', '2026-12-21'), false);
    assert.equal(isDateOnlyExpired('2026-12-22', '2026-12-21'), false);
    assert.equal(isDateOnlyExpired(null, '2026-12-21'), false);
  });

  it('classifies interviews and validates safe meeting URLs', () => {
    const base = {
      application_id: 1,
      interview_id: 2,
      job_title: 'Dev',
      company_name: 'Co',
      scheduled_time: '2026-12-30 10:00:00',
      meeting_link: 'https://meet.jit.si/abc',
      status: 'scheduled',
      decision: null,
    };
    assert.equal(classifyInterviewRecord(base, new Set([1])), 'active');
    assert.equal(classifyInterviewRecord(base, new Set([99])), 'history');
    assert.equal(classifyInterviewRecord({ ...base, status: 'cancelled' }, new Set([1])), 'history');
    assert.equal(classifyInterviewRecord({ ...base, status: 'completed' }, new Set([1])), 'history');
    assert.equal(classifyInterviewRecord({ ...base, decision: 'selected' }), 'history');
    assert.equal(classifyInterviewRecord({ ...base, decision: 'rejected' }), 'history');
    assert.equal(classifyInterviewRecord({ ...base, decision: 'REJECT' }), 'history');
    assert.equal(classifyInterviewRecord({ ...base, decision: null }), 'active');

    assert.equal(isSafeMeetingUrl('https://meet.jit.si/abc'), true);
    assert.equal(isSafeMeetingUrl('javascript:alert(1)'), false);
    assert.equal(isSafeMeetingUrl('data:text/html,hi'), false);
    assert.equal(isSafeMeetingUrl(''), false);
  });

  it('maps canonical status tones cleanly as plain-text classes', () => {
    assert.equal(getStatusTextClass('Pending'), 'text-text-muted');
    assert.equal(getStatusTextClass('ATS Passed'), 'text-text-main');
    assert.equal(getStatusTextClass('Shortlisted'), 'text-primary');
    assert.equal(getStatusTextClass('Selected'), 'text-success');
    assert.equal(getStatusTextClass('Rejected'), 'text-danger');
    assert.equal(getStatusTextClass('Cancelled'), 'text-text-muted');
  });

  it('defensively suppresses unsupported RISK-stage rejection reasons even with unsanitized input', () => {
    assert.equal(isRiskRejectionStage('RISK'), true);
    assert.equal(isRiskRejectionStage('  risk  '), true);
    assert.equal(isRiskRejectionStage('Risk'), true);
    assert.equal(isRiskRejectionStage('EXAM'), false);
    assert.equal(isRiskRejectionStage(null), false);
    assert.equal(isRiskRejectionStage(undefined), false);
    assert.equal(isRiskRejectionStage('   '), false);

    assert.equal(
      getDisplayRejectionReason({ rejection_stage: 'RISK', rejection_reason: 'UNSANITIZED_SENTINEL' }),
      RISK_WITHHELD_NOTICE
    );
    assert.equal(
      getDisplayRejectionReason({ rejection_stage: '  risk ', rejection_reason: 'UNSANITIZED_SENTINEL' }),
      RISK_WITHHELD_NOTICE
    );
    assert.equal(
      getDisplayRejectionReason({ rejection_stage: 'EXAM', rejection_reason: 'Below exam cutoff' }),
      'Below exam cutoff'
    );
    assert.equal(
      getDisplayRejectionReason({ rejection_stage: null, rejection_reason: 'Legacy reason' }),
      'Legacy reason'
    );
    assert.equal(
      getDisplayRejectionReason({ rejection_stage: 'ATS', rejection_reason: null }),
      null
    );
  });
});
