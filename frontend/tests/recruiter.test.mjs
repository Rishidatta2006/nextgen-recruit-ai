import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AxiosError, AxiosHeaders } from 'axios';
import { formatRecruiterApiError } from '../src/services/recruiterService.ts';
import {
  addNormalizedSkill,
  buildApplicantsReturnPath,
  buildCandidateReviewPath,
  clearUncertainJobSubmitState,
  detectCompanyProfileChanges,
  filterAndSortRecruiterJobs,
  filterRecruiterApplicants,
  formatAtsEvidence,
  formatCodingEvidence,
  formatExamEvidence,
  formatJobDateOnly,
  formatNaiveInterviewDateTime,
  getApplicantStatusDisplay,
  getCandidateActionPermissions,
  getDashboardStageTotal,
  getJobStatusDisplay,
  getJobStatusTotal,
  getNowInOffsetWallClock,
  getVerificationStatusDisplay,
  isApprovedJobDeadlinePassed,
  isDateOnlyBeforeToday,
  isSafeMeetingUrl,
  isScheduledDateTimeInPast,
  isValidDateOnly,
  markUncertainJobListReviewed,
  MAX_SCHEDULE_NOTES_LENGTH,
  normalizeCompanyProfileInput,
  normalizeJobCreateInput,
  normalizeJobSkills,
  parseCreateJobResponse,
  parseInterviewRescheduleResponse,
  parseInterviewResultResponse,
  parseInterviewScheduleResponse,
  parsePositiveIntParam,
  parseRecruiterApplicantFilter,
  parseRecruiterApplicantsResponse,
  parseRecruiterAiDecisionResponse,
  parseRecruiterAiDetailResponse,
  parseRecruiterAiSessionsResponse,
  parseRecruiterDashboardResponse,
  parseRecruiterDecisionResponse,
  parseRecruiterInterviewsResponse,
  parseRecruiterJobsResponse,
  parseRecruiterProfileMutationResponse,
  parseRecruiterProfileResponse,
  parseUtcOffsetMinutes,
  partitionCandidateInterviews,
  RECRUITER_APPLICANT_FILTERS,
  readUncertainJobSubmitState,
  recordUncertainJobSubmit,
  serializeScheduledDateTime,
  validateCompanyProfileInput,
  validateInterviewRescheduleInput,
  validateInterviewResultInput,
  validateInterviewScheduleInput,
  validateJobCreateInput,
  validateRecruiterDecisionInput,
} from '../src/types/recruiter.ts';

describe('types/recruiter dashboard runtime validation', () => {
  it('accepts no-profile dashboard with zero counts', () => {
    const parsed = parseRecruiterDashboardResponse({
      has_profile: false,
      recruiter_name: 'New Recruiter',
      total_jobs_posted: 0,
      total_applicants: 0,
      shortlisted_candidates: 0,
      interviews_scheduled: 0,
      selected_candidates: 0,
      stage_counts: {
        Pending: 0,
        'ATS Passed': 0,
        Shortlisted: 0,
        Selected: 0,
        Rejected: 0,
      },
      job_status_counts: {
        'Pending Approval': 0,
        Approved: 0,
        Rejected: 0,
        Closed: 0,
      },
    });
    assert.ok(parsed);
    assert.equal(parsed.has_profile, false);
    assert.equal(parsed.total_jobs_posted, 0);
    assert.equal(parsed.total_applicants, 0);
    assert.equal(getDashboardStageTotal(parsed.stage_counts), 0);
    assert.equal(getJobStatusTotal(parsed.job_status_counts), 0);
  });

  it('validates populated dashboard with overlapping milestones and mutually exclusive distributions', () => {
    const parsed = parseRecruiterDashboardResponse({
      has_profile: true,
      recruiter_name: 'Alex',
      total_jobs_posted: 4,
      total_applicants: 5,
      shortlisted_candidates: 2,
      interviews_scheduled: 1,
      selected_candidates: 1,
      stage_counts: {
        Pending: 1,
        'ATS Passed': 1,
        Shortlisted: 1,
        Selected: 1,
        Rejected: 1,
      },
      job_status_counts: {
        'Pending Approval': 1,
        Approved: 1,
        Rejected: 1,
        Closed: 1,
      },
    });
    assert.ok(parsed);
    assert.equal(parsed.shortlisted_candidates, 2);
    assert.equal(getDashboardStageTotal(parsed.stage_counts), 5);
    assert.equal(getJobStatusTotal(parsed.job_status_counts), 4);
  });

  it('rejects malformed dashboard responses and inconsistent chart totals', () => {
    const base = {
      has_profile: true,
      recruiter_name: 'Alex',
      total_jobs_posted: 2,
      total_applicants: 3,
      shortlisted_candidates: 0,
      interviews_scheduled: 0,
      selected_candidates: 0,
      stage_counts: {
        Pending: 1,
        'ATS Passed': 1,
        Shortlisted: 0,
        Selected: 0,
        Rejected: 1,
      },
      job_status_counts: {
        'Pending Approval': 1,
        Approved: 1,
        Rejected: 0,
        Closed: 0,
      },
    };
    // Stage sum mismatch
    assert.equal(
      parseRecruiterDashboardResponse({
        ...base,
        stage_counts: { ...base.stage_counts, Pending: 2 },
      }),
      null
    );
    // Job status sum mismatch
    assert.equal(
      parseRecruiterDashboardResponse({
        ...base,
        job_status_counts: { ...base.job_status_counts, Closed: 1 },
      }),
      null
    );
    // Negative value
    assert.equal(parseRecruiterDashboardResponse({ ...base, total_applicants: -1 }), null);
    // Missing has_profile
    const withoutHasProfile = { ...base };
    delete withoutHasProfile.has_profile;
    assert.equal(parseRecruiterDashboardResponse(withoutHasProfile), null);
    // Non-object
    assert.equal(parseRecruiterDashboardResponse(null), null);
  });
});

describe('types/recruiter profile validation and verification mapping', () => {
  it('handles null profile, populated profile, and unexpected verification values safely', () => {
    assert.deepEqual(parseRecruiterProfileResponse({ success: true, data: null }), {
      profile: null,
    });

    const approved = parseRecruiterProfileResponse({
      success: true,
      data: {
        recruiter_id: 4,
        company_name: 'Acme Corp',
        company_email: 'hr@acme.example',
        company_size: '51-200',
        verification_status: 'approved',
      },
    });
    assert.equal(approved?.profile?.verification_status, 'approved');
    assert.equal(getVerificationStatusDisplay('approved').label, 'Verified');

    // Unexpected verification value maps safely to 'unknown' (never assumed approved!)
    const unknown = parseRecruiterProfileResponse({
      success: true,
      data: {
        recruiter_id: 4,
        company_name: 'Acme Corp',
        company_email: 'hr@acme.example',
        company_size: null,
        verification_status: 'auto_approved_bogus',
      },
    });
    assert.equal(unknown?.profile?.verification_status, 'unknown');
    assert.equal(getVerificationStatusDisplay('unknown').label, 'Status unavailable');
    assert.equal(
      getVerificationStatusDisplay(null).label,
      'Company profile not created'
    );
    assert.equal(
      getVerificationStatusDisplay('pending_verification').label,
      'Pending verification'
    );
    assert.equal(
      getVerificationStatusDisplay('rejected').label,
      'Verification rejected'
    );

    // Malformed payloads rejected
    assert.equal(parseRecruiterProfileResponse({ success: false, data: null }), null);
    assert.equal(parseRecruiterProfileResponse({ success: true, data: { recruiter_id: 0 } }), null);
  });

  it('parses mutation response authoritatively', () => {
    const res = parseRecruiterProfileMutationResponse(
      {
        success: true,
        message: 'Profile updated. Material company changes require admin re-verification.',
        data: {
          recruiter_id: 4,
          company_name: 'Acme Holdings',
          company_email: 'hr@acme.example',
          company_size: '51-200',
          verification_status: 'pending_verification',
        },
      },
      'Fallback'
    );
    assert.equal(res?.profile.verification_status, 'pending_verification');
    assert.match(res?.message ?? '', /re-verification/);
    assert.equal(parseRecruiterProfileMutationResponse({ success: true }, 'Fallback'), null);
  });

  it('normalizes and validates create/update inputs matching backend limits', () => {
    assert.deepEqual(
      normalizeCompanyProfileInput({
        companyName: '  Acme Corp  ',
        companyEmail: '  HR@ACME.EXAMPLE  ',
        companySize: '   ',
      }),
      {
        company_name: 'Acme Corp',
        company_email: 'hr@acme.example',
        company_size: null,
      }
    );

    assert.deepEqual(
      validateCompanyProfileInput({
        companyName: 'Acme Corp',
        companyEmail: 'hr@acme.example',
        companySize: '11-50',
      }),
      {}
    );

    const invalid = validateCompanyProfileInput({
      companyName: 'A',
      companyEmail: 'not-an-email',
      companySize: 'x'.repeat(51),
    });
    assert.ok(invalid.companyName);
    assert.ok(invalid.companyEmail);
    assert.ok(invalid.companySize);

    const tooLong = validateCompanyProfileInput({
      companyName: 'A'.repeat(151),
      companyEmail: `${'a'.repeat(145)}@example.com`,
      companySize: '',
    });
    assert.ok(tooLong.companyName);
    assert.ok(tooLong.companyEmail);
  });

  it('detects material changes, size-only updates, clearing, and no-ops accurately', () => {
    const approved = {
      recruiter_id: 4,
      company_name: 'Acme Corp',
      company_email: 'hr@acme.example',
      company_size: '11-50',
      verification_status: 'approved',
    };

    // No-op (whitespace & case differences only)
    const noop = detectCompanyProfileChanges(approved, {
      companyName: '  Acme Corp  ',
      companyEmail: '  HR@ACME.EXAMPLE ',
      companySize: '11-50',
    });
    assert.equal(noop.isNoOp, true);
    assert.equal(noop.willResetVerification, false);
    assert.deepEqual(noop.payload, {});

    // Size-only update preserves approval and omits unchanged fields
    const sizeOnly = detectCompanyProfileChanges(approved, {
      companyName: 'Acme Corp',
      companyEmail: 'hr@acme.example',
      companySize: '201-500',
    });
    assert.equal(sizeOnly.hasChanges, true);
    assert.equal(sizeOnly.materialChanged, false);
    assert.equal(sizeOnly.sizeChanged, true);
    assert.equal(sizeOnly.willResetVerification, false);
    assert.deepEqual(sizeOnly.payload, { company_size: '201-500' });

    // Clearing optional company_size sends explicit null
    const cleared = detectCompanyProfileChanges(approved, {
      companyName: 'Acme Corp',
      companyEmail: 'hr@acme.example',
      companySize: '  ',
    });
    assert.equal(cleared.sizeChanged, true);
    assert.equal(cleared.willResetVerification, false);
    assert.deepEqual(cleared.payload, { company_size: null });

    // Material name change on approved profile flags verification reset
    const matName = detectCompanyProfileChanges(approved, {
      companyName: 'Acme Holdings',
      companyEmail: 'hr@acme.example',
      companySize: '11-50',
    });
    assert.equal(matName.materialChanged, true);
    assert.equal(matName.willResetVerification, true);
    assert.deepEqual(matName.payload, { company_name: 'Acme Holdings' });

    // Material email change on rejected profile flags resubmission to pending
    const rejected = { ...approved, verification_status: 'rejected' };
    const matEmail = detectCompanyProfileChanges(rejected, {
      companyName: 'Acme Corp',
      companyEmail: 'verified@acme.example',
      companySize: '11-50',
    });
    assert.equal(matEmail.materialChanged, true);
    assert.equal(matEmail.willResetVerification, true);
    assert.deepEqual(matEmail.payload, { company_email: 'verified@acme.example' });
  });
});

describe('types/recruiter jobs summary validation', () => {
  it('validates zero and populated job rows and rejects malformed payloads', () => {
    assert.deepEqual(parseRecruiterJobsResponse({ success: true, data: [] }), []);
    const jobs = parseRecruiterJobsResponse({
      success: true,
      data: [
        {
          job_id: 12,
          title: 'Platform Engineer',
          status: 'Approved',
          total_applicants: 0,
          ats_passed_applicants: 0,
          qualified_applicants: 0,
          location: null,
          job_type: 'Full-time',
          last_date: null,
          created_at: '2026-12-20 10:00:00',
        },
      ],
    });
    assert.equal(jobs?.length, 1);
    assert.equal(jobs?.[0].total_applicants, 0);
    assert.equal(jobs?.[0].qualified_applicants, 0);
    assert.equal(parseRecruiterJobsResponse({ success: true, data: [{ job_id: 0 }] }), null);
  });
});

describe('types/recruiter job creation, status, deadlines, and filtering', () => {
  it('normalizes and deduplicates job skills safely', () => {
    assert.deepEqual(normalizeJobSkills([' Python ', 'react', 'PYTHON', '  ', 'Node  JS']), [
      'Python',
      'react',
      'Node JS',
    ]);
    assert.equal(addNormalizedSkill(['React'], '  ').ok, false);
    assert.equal(addNormalizedSkill(['React'], 'react').ok, false);
    const added = addNormalizedSkill(['React'], 'TypeScript, GraphQL, react');
    assert.equal(added.ok, true);
    assert.deepEqual(added.skills, ['React', 'TypeScript', 'GraphQL']);
  });

  it('normalizes and validates job creation payloads matching backend contracts', () => {
    const today = '2026-12-21';
    const validInput = {
      title: '  Backend Engineer  ',
      description: 'Build reliable Python APIs and maintain database integrity cleanly.',
      skills: ['Python', 'FastAPI', 'python'],
      requiredSkillLevel: 'Intermediate',
      experienceRequired: ' 2-4 years ',
      salary: '   ',
      location: ' Remote ',
      jobType: 'Full-time',
      lastDate: today,
    };
    assert.deepEqual(validateJobCreateInput(validInput, today), {});
    assert.deepEqual(normalizeJobCreateInput(validInput), {
      title: 'Backend Engineer',
      description: 'Build reliable Python APIs and maintain database integrity cleanly.',
      required_skills: 'Python, FastAPI',
      required_skill_level: 'Intermediate',
      experience_required: '2-4 years',
      salary: null,
      location: 'Remote',
      job_type: 'Full-time',
      last_date: '2026-12-21',
    });

    // Required field, enum, and length errors
    const invalid = validateJobCreateInput(
      {
        title: 'Hi',
        description: 'Too short',
        skills: [],
        requiredSkillLevel: 'Expert',
        experienceRequired: '  ',
        salary: 's'.repeat(101),
        location: 'l'.repeat(151),
        jobType: 'Hybrid',
        lastDate: '2026-12-20',
      },
      today
    );
    assert.ok(invalid.title);
    assert.ok(invalid.description);
    assert.ok(invalid.skills);
    assert.ok(invalid.requiredSkillLevel);
    assert.ok(invalid.experienceRequired);
    assert.ok(invalid.salary);
    assert.ok(invalid.location);
    assert.ok(invalid.jobType);
    assert.ok(invalid.lastDate);
  });

  it('handles date-only deadlines without timezone shifting', () => {
    assert.equal(isValidDateOnly('2026-12-21'), true);
    assert.equal(isValidDateOnly('2026-02-30'), false);
    assert.equal(isValidDateOnly('not-a-date'), false);
    assert.equal(isDateOnlyBeforeToday('2026-12-20', '2026-12-21'), true);
    assert.equal(isDateOnlyBeforeToday('2026-12-21', '2026-12-21'), false);
    assert.equal(isDateOnlyBeforeToday('2026-12-22', '2026-12-21'), false);
    assert.equal(formatJobDateOnly(null), 'No deadline');
    assert.match(formatJobDateOnly('2026-12-21'), /21/);
    assert.equal(formatJobDateOnly('bad-date'), 'Date unavailable');
  });

  it('parses job creation response and maps known/unknown job statuses honestly', () => {
    assert.deepEqual(
      parseCreateJobResponse({
        success: true,
        message: 'Job posted successfully. Awaiting admin approval.',
        data: { job_id: 42 },
      }),
      {
        job_id: 42,
        message: 'Job posted successfully. Awaiting admin approval.',
      }
    );
    assert.equal(parseCreateJobResponse({ success: true, data: { job_id: 0 } }), null);
    assert.equal(parseCreateJobResponse({ success: false, data: { job_id: 1 } }), null);

    assert.equal(getJobStatusDisplay('Pending Approval').label, 'Pending Approval');
    assert.equal(getJobStatusDisplay('Pending Approval').toneClass, 'text-text-muted');
    assert.equal(getJobStatusDisplay('Approved').toneClass, 'text-success');
    assert.equal(getJobStatusDisplay('Rejected').toneClass, 'text-danger');
    assert.equal(getJobStatusDisplay('Closed').label, 'Closed');
    assert.equal(getJobStatusDisplay('Draft').label, 'Unknown');
    assert.equal(getJobStatusDisplay('Active').isKnown, false);
  });

  it('filters, sorts deterministically, and flags expired approved jobs without changing status', () => {
    const today = '2026-12-21';
    const sample = [
      {
        job_id: 1,
        title: 'Alpha Role',
        status: 'Approved',
        total_applicants: 0,
        ats_passed_applicants: 0,
        qualified_applicants: 0,
        location: 'Remote',
        job_type: 'Full-time',
        last_date: '2026-12-10',
        created_at: '2026-12-01 10:00:00',
      },
      {
        job_id: 2,
        title: 'Beta Role',
        status: 'Pending Approval',
        total_applicants: 0,
        ats_passed_applicants: 0,
        qualified_applicants: 0,
        location: 'Pune',
        job_type: 'Contract',
        last_date: '2026-12-10',
        created_at: '2026-12-01 10:00:00',
      },
      {
        job_id: 3,
        title: 'Gamma Role',
        status: 'Approved',
        total_applicants: 5,
        ats_passed_applicants: 3,
        qualified_applicants: 1,
        location: 'Bengaluru',
        job_type: 'Full-time',
        last_date: '2026-12-21',
        created_at: '2026-12-15 10:00:00',
      },
    ];

    // Tie on created_at breaks deterministically by job_id DESC
    const allSorted = filterAndSortRecruiterJobs(sample, {
      search: '',
      statusFilter: 'All',
      jobTypeFilter: 'All',
    });
    assert.deepEqual(
      allSorted.map((j) => j.job_id),
      [3, 2, 1]
    );

    const approvedFullTime = filterAndSortRecruiterJobs(sample, {
      search: 'alpha',
      statusFilter: 'Approved',
      jobTypeFilter: 'Full-time',
    });
    assert.deepEqual(
      approvedFullTime.map((j) => j.job_id),
      [1]
    );

    // Approved past deadline flags deadlinePassed WITHOUT altering status
    assert.equal(isApprovedJobDeadlinePassed(sample[0], today), true);
    assert.equal(isApprovedJobDeadlinePassed(sample[1], today), false);
    assert.equal(isApprovedJobDeadlinePassed(sample[2], today), false);
    assert.equal(sample[0].status, 'Approved');

    // Restrained verification status tones (Section 11)
    assert.equal(getVerificationStatusDisplay('pending_verification').toneClass, 'text-text-muted');
    assert.equal(getVerificationStatusDisplay('unknown').toneClass, 'text-text-muted');
    assert.equal(getVerificationStatusDisplay('approved').toneClass, 'text-success');
    assert.equal(getVerificationStatusDisplay('rejected').toneClass, 'text-danger');
  });
});

describe('types/recruiter applicants pipeline and candidate review validation', () => {
  const baseApplicant = {
    application_id: 101,
    applicant_name: 'Jordan Lee',
    email: 'jordan@example.com',
    ats_score: 0,
    eligibility_status: 0,
    ats_passed: false,
    exam_percentage: null,
    exam_passed: false,
    exam_status: null,
    shortlisted: false,
    pipeline_stage: 'ats_pending',
    interview_scheduled: false,
    interview_status: null,
    interview_link: null,
    interview_time: null,
    interview_decision: null,
    recruiter_decision: null,
    resume_path: '/var/private/resumes/secret.pdf',
    has_resume: true,
    applied_at: '2026-12-20T09:30:00Z',
    final_score: 91.2,
    efficiency_score: 88.0,
    quality_score: 85.0,
    ai_score: 77.5,
    behavior_score: 64.0,
    ai_review_summary: 'Generated summary that must not leak',
    rank: 1,
    trust_score: 42,
    risk_level: 'high',
    hiring_signal: 'strong_no',
    test_case_score: null,
    coding_passed_tests: null,
    coding_total_tests: null,
    coding_status: null,
    coding_submissions_count: 0,
  };

  it('validates applicants response, preserves zero/null values, and strips unsupported fields', () => {
    const empty = parseRecruiterApplicantsResponse({
      success: true,
      data: {
        job_id: 7,
        job_title: 'Backend Engineer',
        filter_applied: 'all',
        ats_threshold: 60,
        exam_pass_threshold: 50,
        total_shown: 0,
        applicants: [],
      },
    });
    assert.ok(empty);
    assert.equal(empty.total_shown, 0);
    assert.deepEqual(empty.applicants, []);

    const parsed = parseRecruiterApplicantsResponse({
      success: true,
      data: {
        job_id: 7,
        job_title: 'Backend Engineer',
        filter_applied: 'all',
        ats_threshold: 60,
        exam_pass_threshold: 50,
        total_shown: 1,
        applicants: [
          {
            ...baseApplicant,
            ats_score: 0,
            exam_percentage: 0,
            exam_status: 'fail',
            test_case_score: 0,
            coding_passed_tests: 0,
            coding_total_tests: 3,
            coding_status: 'failed',
            coding_submissions_count: 2,
          },
        ],
      },
    });
    assert.ok(parsed);
    const app = parsed.applicants[0];
    assert.equal(app.ats_score, 0);
    assert.equal(app.exam_percentage, 0);
    assert.equal(app.test_case_score, 0);
    assert.equal(app.coding_passed_tests, 0);
    assert.equal(app.coding_total_tests, 3);
    assert.equal(app.coding_submissions_count, 2);
    assert.equal(app.has_resume, true);

    // Explicitly omitted unsupported / sensitive fields
    for (const forbidden of [
      'resume_path',
      'final_score',
      'efficiency_score',
      'quality_score',
      'ai_score',
      'behavior_score',
      'ai_review_summary',
      'rank',
      'trust_score',
      'risk_level',
      'hiring_signal',
    ]) {
      assert.equal(Object.hasOwn(app, forbidden), false, `Expected ${forbidden} to be stripped`);
    }

    // Rejects malformed payloads
    assert.equal(parseRecruiterApplicantsResponse(null), null);
    assert.equal(parseRecruiterApplicantsResponse({ success: false, data: {} }), null);
    assert.equal(
      parseRecruiterApplicantsResponse({
        success: true,
        data: {
          job_id: 0,
          job_title: 'Bad',
          filter_applied: 'all',
          ats_threshold: 60,
          exam_pass_threshold: 50,
          total_shown: 0,
          applicants: [],
        },
      }),
      null
    );
    assert.equal(
      parseRecruiterApplicantsResponse({
        success: true,
        data: {
          job_id: 7,
          job_title: 'Bad filter',
          filter_applied: 'unknown_filter',
          ats_threshold: 60,
          exam_pass_threshold: 50,
          total_shown: 0,
          applicants: [],
        },
      }),
      null
    );
    assert.equal(
      parseRecruiterApplicantsResponse({
        success: true,
        data: {
          job_id: 7,
          job_title: 'Bad applicant',
          filter_applied: 'all',
          ats_threshold: 60,
          exam_pass_threshold: 50,
          total_shown: 1,
          applicants: [{ ...baseApplicant, has_resume: 'yes' }],
        },
      }),
      null
    );
    assert.equal(
      parseRecruiterApplicantsResponse({
        success: true,
        data: {
          job_id: 7,
          job_title: 'Bad numeric',
          filter_applied: 'all',
          ats_threshold: 60,
          exam_pass_threshold: 50,
          total_shown: 1,
          applicants: [{ ...baseApplicant, ats_score: Number.NaN }],
        },
      }),
      null
    );
  });

  it('parses filter values, positive integer route params, and review navigation paths', () => {
    assert.deepEqual(RECRUITER_APPLICANT_FILTERS, [
      'all',
      'all_passed',
      'qualified',
      'shortlisted',
      'interview',
    ]);
    assert.equal(parseRecruiterApplicantFilter('qualified'), 'qualified');
    assert.equal(parseRecruiterApplicantFilter('  SHORTLISTED  '), 'shortlisted');
    assert.equal(parseRecruiterApplicantFilter('bogus'), 'all');
    assert.equal(parseRecruiterApplicantFilter(null), 'all');

    assert.equal(parsePositiveIntParam('12'), 12);
    assert.equal(parsePositiveIntParam(' 42 '), 42);
    assert.equal(parsePositiveIntParam('0'), null);
    assert.equal(parsePositiveIntParam('-3'), null);
    assert.equal(parsePositiveIntParam('1.5'), null);
    assert.equal(parsePositiveIntParam('12abc'), null);
    assert.equal(parsePositiveIntParam(''), null);
    assert.equal(parsePositiveIntParam(null), null);
    assert.equal(parsePositiveIntParam(undefined), null);

    assert.equal(
      buildCandidateReviewPath(7, 101, 'all'),
      '/recruiter/candidate-performance?job_id=7&application_id=101'
    );
    assert.equal(
      buildCandidateReviewPath(7, 101, 'qualified'),
      '/recruiter/candidate-performance?job_id=7&application_id=101&filter=qualified'
    );
    assert.equal(buildApplicantsReturnPath(7, 'all'), '/recruiter/applicants?job_id=7');
    assert.equal(
      buildApplicantsReturnPath(7, 'shortlisted'),
      '/recruiter/applicants?job_id=7&filter=shortlisted'
    );
    assert.equal(buildApplicantsReturnPath(null, 'all'), '/recruiter/applicants');
  });

  it('maps all canonical pipeline stages and interview details accurately', () => {
    const selected = getApplicantStatusDisplay({
      pipeline_stage: 'selected',
      interview_decision: 'selected',
      recruiter_decision: 'interview',
      interview_scheduled: false,
      interview_status: 'completed',
      shortlisted: true,
      eligibility_status: 1,
    });
    assert.equal(selected.label, 'Selected');
    assert.doesNotMatch(selected.label, /confirmed hire/i);
    assert.equal(selected.detail, 'Interview completed');

    assert.equal(
      getApplicantStatusDisplay({
        pipeline_stage: 'interview_rejected',
        interview_decision: 'rejected',
        recruiter_decision: 'rejected',
        interview_scheduled: false,
        interview_status: null,
        shortlisted: false,
        eligibility_status: 1,
      }).label,
      'Rejected'
    );

    const scheduled = getApplicantStatusDisplay({
      pipeline_stage: 'interview_scheduled',
      interview_decision: null,
      recruiter_decision: 'interview',
      interview_scheduled: true,
      interview_status: 'scheduled',
      shortlisted: true,
      eligibility_status: 1,
    });
    assert.equal(scheduled.label, 'Interview scheduled');
    assert.equal(scheduled.detail, 'Shortlisted');

    const invitationOnly = getApplicantStatusDisplay({
      pipeline_stage: 'shortlisted',
      interview_decision: null,
      recruiter_decision: 'interview',
      interview_scheduled: false,
      interview_status: null,
      shortlisted: true,
      eligibility_status: 1,
    });
    assert.equal(invitationOnly.label, 'Shortlisted');
    assert.equal(invitationOnly.detail, 'Interview invitation recorded');

    const cancelledIv = getApplicantStatusDisplay({
      pipeline_stage: 'shortlisted',
      interview_decision: null,
      recruiter_decision: 'interview',
      interview_scheduled: false,
      interview_status: 'cancelled',
      shortlisted: true,
      eligibility_status: 1,
    });
    assert.equal(cancelledIv.detail, 'Previous interview cancelled');

    assert.equal(
      getApplicantStatusDisplay({
        pipeline_stage: 'exam_passed',
        interview_decision: null,
        recruiter_decision: null,
        interview_scheduled: false,
        interview_status: null,
        shortlisted: false,
        eligibility_status: 1,
      }).label,
      'Exam passed'
    );
    assert.equal(
      getApplicantStatusDisplay({
        pipeline_stage: 'ats_passed',
        interview_decision: null,
        recruiter_decision: null,
        interview_scheduled: false,
        interview_status: null,
        shortlisted: false,
        eligibility_status: 1,
      }).label,
      'ATS passed'
    );
    assert.equal(
      getApplicantStatusDisplay({
        pipeline_stage: 'ats_pending',
        interview_decision: null,
        recruiter_decision: null,
        interview_scheduled: false,
        interview_status: null,
        shortlisted: false,
        eligibility_status: 0,
      }).label,
      'Pending assessment'
    );
    assert.equal(
      getApplicantStatusDisplay({
        pipeline_stage: 'ats_failed',
        interview_decision: null,
        recruiter_decision: null,
        interview_scheduled: false,
        interview_status: null,
        shortlisted: false,
        eligibility_status: 2,
      }).label,
      'Rejected (ATS)'
    );
    assert.equal(
      getApplicantStatusDisplay({
        pipeline_stage: 'mystery_stage',
        interview_decision: null,
        recruiter_decision: null,
        interview_scheduled: false,
        interview_status: null,
        shortlisted: false,
        eligibility_status: 0,
      }).label,
      'Status unavailable'
    );
  });

  it('formats ATS, exam, and coding submission evidence honestly', () => {
    // Pending ATS with initial 0.0 score must NOT show 0.0%
    assert.deepEqual(formatAtsEvidence({ ats_score: 0, eligibility_status: 0 }, 60), {
      valueText: 'Not yet evaluated',
      stateLabel: 'ATS screening is pending.',
    });
    assert.equal(
      formatAtsEvidence({ ats_score: null, eligibility_status: 1 }, 60).valueText,
      'Evaluation unavailable'
    );
    assert.equal(
      formatAtsEvidence({ ats_score: 0, eligibility_status: 2 }, 60).valueText,
      '0.0%'
    );
    assert.match(
      formatAtsEvidence({ ats_score: 75.5, eligibility_status: 1 }, 60).stateLabel,
      /Meets advisory threshold \(60%\)/
    );
    assert.match(
      formatAtsEvidence({ ats_score: 40, eligibility_status: 2 }, 60).stateLabel,
      /Below advisory threshold \(60%\)/
    );

    assert.equal(
      formatExamEvidence({ exam_percentage: null, exam_status: null }, 50).valueText,
      'Not yet evaluated'
    );
    assert.deepEqual(formatExamEvidence({ exam_percentage: 0, exam_status: 'fail' }, 50), {
      valueText: '0.0%',
      stateLabel: 'Did not meet exam threshold (50%)',
    });
    assert.deepEqual(formatExamEvidence({ exam_percentage: 82, exam_status: 'pass' }, 50), {
      valueText: '82.0%',
      stateLabel: 'Passed exam threshold (50%)',
    });
    assert.equal(
      formatExamEvidence({ exam_percentage: 50, exam_status: 'pending' }, 50).stateLabel,
      'Exam status: pending'
    );

    const noCoding = formatCodingEvidence({
      test_case_score: null,
      coding_passed_tests: null,
      coding_total_tests: null,
      coding_status: null,
      coding_submissions_count: 0,
    });
    assert.equal(noCoding.hasEvidence, false);
    assert.equal(noCoding.scoreText, 'Not yet evaluated');

    const singleZero = formatCodingEvidence({
      test_case_score: 0,
      coding_passed_tests: 0,
      coding_total_tests: 3,
      coding_status: 'failed',
      coding_submissions_count: 1,
    });
    assert.equal(singleZero.hasEvidence, true);
    assert.equal(singleZero.scoreText, '0.0%');
    assert.equal(singleZero.testsText, '0 / 3 tests passed');
    assert.equal(singleZero.statusText, 'Failed');
    assert.match(singleZero.submissionsNote, /1 recorded submission/);

    const multi = formatCodingEvidence({
      test_case_score: 100,
      coding_passed_tests: 4,
      coding_total_tests: 4,
      coding_status: 'passed',
      coding_submissions_count: 3,
    });
    assert.equal(multi.statusText, 'Passed');
    assert.match(multi.submissionsNote, /out of 3 recorded/);
    assert.match(multi.submissionsNote, /does not represent an overall coding assessment score/);
  });

  it('filters applicant records safely by name, email, application ID, and status label', () => {
    const records = [
      {
        ...baseApplicant,
        application_id: 101,
        applicant_name: 'Jordan Lee',
        email: 'jordan@example.com',
        pipeline_stage: 'shortlisted',
      },
      {
        ...baseApplicant,
        application_id: 205,
        applicant_name: 'Priya Nair',
        email: null,
        pipeline_stage: 'ats_pending',
      },
    ];

    assert.equal(filterRecruiterApplicants(records, '').length, 2);
    assert.deepEqual(
      filterRecruiterApplicants(records, 'jordan').map((r) => r.application_id),
      [101]
    );
    assert.deepEqual(
      filterRecruiterApplicants(records, '205').map((r) => r.application_id),
      [205]
    );
    assert.deepEqual(
      filterRecruiterApplicants(records, 'pending assessment').map((r) => r.application_id),
      [205]
    );
    assert.deepEqual(
      filterRecruiterApplicants(records, 'example.com').map((r) => r.application_id),
      [101]
    );
    assert.equal(filterRecruiterApplicants(records, 'nonexistent').length, 0);
  });
});

function makeRecruiterAxiosError(status, data, code, message = 'Request failed') {
  if (status === null) {
    return new AxiosError(message, code);
  }
  return new AxiosError(message, code, {}, {}, {
    status,
    statusText: '',
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
    data,
  });
}

describe('types/recruiter interview scheduling, timezone safety, and human decisions', () => {
  it('validates decision, schedule, and reschedule inputs accurately', () => {
    assert.equal(validateRecruiterDecisionInput(10, 'interview'), 'interview');
    assert.equal(validateRecruiterDecisionInput(10, 'reject'), 'reject');
    assert.equal(validateRecruiterDecisionInput(0, 'interview'), null);
    assert.equal(validateRecruiterDecisionInput(10, 'selected'), null);
    assert.equal(validateRecruiterDecisionInput(10, 'maybe'), null);

    assert.equal(validateInterviewResultInput(10, 'selected'), 'selected');
    assert.equal(validateInterviewResultInput(10, 'rejected'), 'rejected');
    assert.equal(validateInterviewResultInput(-1, 'selected'), null);
    assert.equal(validateInterviewResultInput(10, 'reject'), null);

    const fixedNow = new Date(2026, 11, 21, 12, 0, 0); // Dec 21, 2026 12:00 local

    // Valid future schedule
    const ok = validateInterviewScheduleInput(
      { date: '2026-12-22', time: '09:30', notes: '  Technical screen  ' },
      fixedNow
    );
    assert.deepEqual(ok.errors, {});
    assert.equal(ok.scheduledTime, '2026-12-22 09:30');
    assert.equal(ok.normalizedNotes, 'Technical screen');

    // Empty / invalid date & time
    const missing = validateInterviewScheduleInput({ date: '', time: '' }, fixedNow);
    assert.ok(missing.errors.date);
    assert.ok(missing.errors.time);
    assert.equal(missing.scheduledTime, null);

    const badDate = validateInterviewScheduleInput(
      { date: '2026-02-30', time: '25:00', notes: 'x'.repeat(MAX_SCHEDULE_NOTES_LENGTH + 1) },
      fixedNow
    );
    assert.ok(badDate.errors.date);
    assert.ok(badDate.errors.time);
    assert.ok(badDate.errors.notes);
    assert.equal(badDate.scheduledTime, null);

    // Past local date/time rejected
    const pastTime = validateInterviewScheduleInput(
      { date: '2026-12-21', time: '11:59' },
      fixedNow
    );
    assert.ok(pastTime.errors.time);
    assert.equal(pastTime.scheduledTime, null);

    // Reschedule rejects no-op matching existing time and accepts new future time
    const noopResched = validateInterviewRescheduleInput(
      { date: '2026-12-22', time: '09:30' },
      '2026-12-22 09:30:00',
      fixedNow
    );
    assert.ok(noopResched.errors.time);
    assert.equal(noopResched.scheduledTime, null);

    const okResched = validateInterviewRescheduleInput(
      { date: '2026-12-22', time: '10:30' },
      '2026-12-22 09:30:00',
      fixedNow
    );
    assert.deepEqual(okResched.errors, {});
    assert.equal(okResched.scheduledTime, '2026-12-22 10:30');
  });

  it('serializes and formats naive timestamps without appending Z or UTC shifting', () => {
    assert.equal(serializeScheduledDateTime('2026-12-22', '14:05'), '2026-12-22 14:05');
    assert.equal(serializeScheduledDateTime('2026-12-22', '14:5'), null);
    assert.equal(serializeScheduledDateTime('2026-13-01', '14:05'), null);
    assert.equal(formatNaiveInterviewDateTime('2026-12-22 14:05:00'), '2026-12-22 14:05');
    assert.equal(formatNaiveInterviewDateTime('2026-12-22T14:05:00'), '2026-12-22 14:05');
    assert.equal(formatNaiveInterviewDateTime(''), 'Date unavailable');
    assert.equal(formatNaiveInterviewDateTime(null), 'Date unavailable');
    assert.doesNotMatch(formatNaiveInterviewDateTime('2026-12-22 14:05:00'), /Z$/);

    const fixedNow = new Date(2026, 11, 21, 12, 0, 0);
    assert.equal(isScheduledDateTimeInPast('2026-12-21 11:59', fixedNow), true);
    assert.equal(isScheduledDateTimeInPast('2026-12-21 12:01', fixedNow), false);
    assert.equal(isScheduledDateTimeInPast('not-a-date', fixedNow), false);

    // Authoritative backend UTC offset parsing & wall-clock calculation
    assert.equal(parseUtcOffsetMinutes('UTC+05:30'), 330);
    assert.equal(parseUtcOffsetMinutes('Asia/Kolkata (UTC+05:30)'), 330);
    assert.equal(parseUtcOffsetMinutes('UTC-04:00'), -240);
    assert.equal(parseUtcOffsetMinutes('UTC+00:00'), 0);
    assert.equal(parseUtcOffsetMinutes('invalid'), null);
    assert.equal(parseUtcOffsetMinutes(null), null);

    const utcRef = new Date(Date.UTC(2026, 11, 21, 10, 0, 0)); // 10:00 UTC
    const istWall = getNowInOffsetWallClock(330, utcRef); // 15:30 IST
    assert.equal(istWall.getHours(), 15);
    assert.equal(istWall.getMinutes(), 30);
    const estWall = getNowInOffsetWallClock(-300, utcRef); // 05:00 EST
    assert.equal(estWall.getHours(), 5);
    assert.equal(estWall.getMinutes(), 0);
    assert.equal(isScheduledDateTimeInPast('2026-12-21 14:00', istWall), true);
    assert.equal(isScheduledDateTimeInPast('2026-12-21 14:00', estWall), false);
  });

  it('validates meeting URLs strictly as http or https without control chars', () => {
    assert.equal(isSafeMeetingUrl('https://meet.jit.si/NextGenRecruit_1_abc'), true);
    assert.equal(isSafeMeetingUrl('http://localhost:8080/room'), true);
    assert.equal(isSafeMeetingUrl('javascript:alert(1)'), false);
    assert.equal(isSafeMeetingUrl('data:text/html,<script>alert(1)</script>'), false);
    assert.equal(isSafeMeetingUrl('vbscript:msgbox(1)'), false);
    assert.equal(isSafeMeetingUrl('file:///etc/passwd'), false);
    assert.equal(isSafeMeetingUrl('/relative/room'), false);
    assert.equal(isSafeMeetingUrl('https://example.com/a\nb'), false);
    assert.equal(isSafeMeetingUrl(''), false);
    assert.equal(isSafeMeetingUrl(null), false);
  });

  it('enforces the authoritative transition matrix and strict first-writer-wins rules', () => {
    const base = {
      pipeline_stage: 'ats_passed',
      eligibility_status: 1,
      interview_scheduled: false,
      interview_status: null,
      interview_decision: null,
      recruiter_decision: null,
    };

    // ATS evaluated -> invite, schedule, pre-interview reject
    const evalState = getCandidateActionPermissions(base);
    assert.equal(evalState.workflowState, 'ats_evaluated');
    assert.equal(evalState.canInvite, true);
    assert.equal(evalState.canSchedule, true);
    assert.equal(evalState.canPreInterviewReject, true);
    assert.equal(evalState.canReschedule, false);
    assert.equal(evalState.canRecordSelection, false);

    // Pending ATS -> invite + pre-interview reject with advisory notice; no direct schedule
    const pendingState = getCandidateActionPermissions({
      ...base,
      pipeline_stage: 'ats_pending',
      eligibility_status: 0,
    });
    assert.equal(pendingState.workflowState, 'ats_pending');
    assert.equal(pendingState.hasPendingAtsNotice, true);
    assert.equal(pendingState.canInvite, true);
    assert.equal(pendingState.canSchedule, false);
    assert.equal(pendingState.canPreInterviewReject, true);

    // Interview invited -> ONLY schedule (blocks repeat invite & pre-interview reject!)
    const invitedState = getCandidateActionPermissions({
      ...base,
      pipeline_stage: 'shortlisted',
      recruiter_decision: 'interview',
    });
    assert.equal(invitedState.workflowState, 'interview_invited');
    assert.equal(invitedState.canSchedule, true);
    assert.equal(invitedState.canInvite, false);
    assert.equal(invitedState.canPreInterviewReject, false);

    // Scheduled -> reschedule + post-interview select/reject; blocks invite/schedule/pre-reject
    const scheduledState = getCandidateActionPermissions({
      ...base,
      pipeline_stage: 'interview_scheduled',
      interview_scheduled: true,
      interview_status: 'scheduled',
      recruiter_decision: 'interview',
    });
    assert.equal(scheduledState.workflowState, 'interview_scheduled');
    assert.equal(scheduledState.canReschedule, true);
    assert.equal(scheduledState.canRecordSelection, true);
    assert.equal(scheduledState.canRecordPostInterviewRejection, true);
    assert.equal(scheduledState.canInvite, false);
    assert.equal(scheduledState.canSchedule, false);
    assert.equal(scheduledState.canPreInterviewReject, false);

    // Cancelled without invitation -> eligible for new invite, schedule, or pre-reject
    const cancelledState = getCandidateActionPermissions({
      ...base,
      interview_status: 'cancelled',
      recruiter_decision: null,
    });
    assert.equal(cancelledState.workflowState, 'interview_cancelled');
    assert.equal(cancelledState.canInvite, true);
    assert.equal(cancelledState.canSchedule, true);
    assert.equal(cancelledState.canPreInterviewReject, true);
    assert.equal(cancelledState.canReschedule, false);

    // Completed interview (pending decision) -> disabled to match Step 7C-1 backend HTTP 409 guard
    const completedState = getCandidateActionPermissions({
      ...base,
      interview_status: 'completed',
      recruiter_decision: 'interview',
    });
    assert.equal(completedState.workflowState, 'interview_completed_pending');
    assert.equal(completedState.canRecordSelection, false);
    assert.equal(completedState.canRecordPostInterviewRejection, false);
    assert.equal(completedState.canReschedule, false);
    assert.equal(completedState.canInvite, false);
    assert.equal(completedState.canSchedule, false);
    assert.equal(completedState.canPreInterviewReject, false);

    // Terminal states -> zero actions permitted
    for (const terminal of [
      { ...base, pipeline_stage: 'selected', interview_decision: 'selected', interview_status: 'completed' },
      { ...base, pipeline_stage: 'interview_rejected', interview_decision: 'rejected', interview_status: 'completed' },
      { ...base, recruiter_decision: 'reject' },
      { ...base, pipeline_stage: 'ats_failed', eligibility_status: 2 },
    ]) {
      const p = getCandidateActionPermissions(terminal);
      assert.equal(p.isTerminal, true);
      assert.equal(p.canInvite, false);
      assert.equal(p.canSchedule, false);
      assert.equal(p.canReschedule, false);
      assert.equal(p.canPreInterviewReject, false);
      assert.equal(p.canRecordSelection, false);
      assert.equal(p.canRecordPostInterviewRejection, false);
    }

    // Unknown states fail closed
    for (const unknown of [
      { ...base, pipeline_stage: 'mystery_stage' },
      { ...base, interview_status: 'paused_unknown' },
      { ...base, recruiter_decision: 'hold_maybe' },
    ]) {
      const p = getCandidateActionPermissions(unknown);
      assert.equal(p.workflowState, 'unknown');
      assert.equal(p.canInvite, false);
      assert.equal(p.canSchedule, false);
      assert.equal(p.canReschedule, false);
      assert.equal(p.canPreInterviewReject, false);
      assert.equal(p.canRecordSelection, false);
      assert.equal(p.canRecordPostInterviewRejection, false);
    }
  });

  it('validates mutation responses, strips extra interview fields, and partitions history deterministically', () => {
    const interviews = parseRecruiterInterviewsResponse({
      success: true,
      data: [
        {
          interview_id: 2,
          application_id: 10,
          applicant_name: 'Jordan Lee',
          job_title: 'Backend Engineer',
          time: '2026-12-28 10:00:00',
          meeting_link: 'https://meet.jit.si/new',
          status: 'scheduled',
          decision: 'pending',
          trust_score: 99,
          notes: 'private',
        },
        {
          interview_id: 1,
          application_id: 10,
          applicant_name: 'Jordan Lee',
          job_title: 'Backend Engineer',
          time: '2027-01-10 10:00:00', // later scheduled_time, but older interview_id!
          meeting_link: 'https://meet.jit.si/old',
          status: 'cancelled',
          decision: 'rejected',
        },
      ],
    });
    assert.ok(interviews);
    assert.equal(interviews.length, 2);
    assert.equal(Object.hasOwn(interviews[0], 'trust_score'), false);
    assert.equal(Object.hasOwn(interviews[0], 'notes'), false);

    // Highest interview_id wins even if cancelled row had a later scheduled_time
    const activePart = partitionCandidateInterviews(interviews, 10, {
      interview_scheduled: true,
      interview_decision: null,
      recruiter_decision: 'interview',
    });
    assert.equal(activePart.activeInterview?.interview_id, 2);
    assert.equal(activePart.historicalInterviews.length, 1);
    assert.equal(activePart.historicalInterviews[0].interview_id, 1);

    // Terminal candidate never exposes an activeInterview
    const terminalPart = partitionCandidateInterviews(interviews, 10, {
      interview_scheduled: false,
      interview_decision: 'selected',
      recruiter_decision: 'selected',
    });
    assert.equal(terminalPart.activeInterview, null);
    assert.equal(terminalPart.historicalInterviews.length, 2);

    // Step 7C-1 11D regression: when created_at disagrees with interview_id,
    // authoritative candidate status/time from GET /recruiter/applicants wins.
    const outOfOrder = [
      {
        interview_id: 16,
        application_id: 50,
        applicant_name: 'Synth',
        job_title: 'Role',
        time: '2027-03-10 10:00:00',
        meeting_link: 'https://meet.jit.si/older_created',
        status: 'scheduled',
        decision: 'pending',
      },
      {
        interview_id: 15,
        application_id: 50,
        applicant_name: 'Synth',
        job_title: 'Role',
        time: '2028-12-20 10:00:00',
        meeting_link: 'https://meet.jit.si/newer_created',
        status: 'cancelled',
        decision: 'pending',
      },
    ];
    const alignedPart = partitionCandidateInterviews(outOfOrder, 50, {
      latest_interview_id: 15,
      interview_scheduled: false,
      interview_decision: null,
      recruiter_decision: 'interview',
      interview_status: 'cancelled',
      interview_time: '2028-12-20 10:00:00',
      interview_link: 'https://meet.jit.si/newer_created',
    });
    assert.equal(alignedPart.latestInterview?.interview_id, 15);
    assert.equal(alignedPart.activeInterview, null);
    assert.equal(alignedPart.needsRefresh, false);
    assert.equal(alignedPart.historicalInterviews.length, 2);
    assert.equal(alignedPart.historicalInterviews[0].interview_id, 15);

    // Missing authoritative latest_interview_id sets needsRefresh=true (never guesses!)
    const missingAuth = partitionCandidateInterviews(outOfOrder, 50, {
      latest_interview_id: 999,
      interview_scheduled: true,
      interview_decision: null,
      recruiter_decision: 'interview',
      interview_status: 'scheduled',
      interview_time: '2028-12-20 10:00:00',
      interview_link: 'https://meet.jit.si/missing',
    });
    assert.equal(missingAuth.latestInterview, null);
    assert.equal(missingAuth.activeInterview, null);
    assert.equal(missingAuth.needsRefresh, true);

    // interview_timezone and latest_interview_id parsed cleanly
    const withTz = parseRecruiterApplicantsResponse({
      success: true,
      data: {
        job_id: 7,
        job_title: 'Backend Engineer',
        filter_applied: 'all',
        ats_threshold: 60,
        exam_pass_threshold: 50,
        interview_timezone: 'UTC+05:30',
        total_shown: 1,
        applicants: [
          {
            application_id: 50,
            applicant_name: 'Synth',
            email: 's@example.com',
            ats_score: 80,
            eligibility_status: 1,
            ats_passed: true,
            exam_percentage: null,
            exam_passed: false,
            exam_status: null,
            shortlisted: false,
            pipeline_stage: 'interview_scheduled',
            latest_interview_id: 15,
            interview_scheduled: true,
            interview_status: 'scheduled',
            interview_link: 'https://meet.jit.si/ok',
            interview_time: '2028-12-20 10:00:00',
            interview_decision: null,
            recruiter_decision: 'interview',
            has_resume: false,
            applied_at: '2026-12-20T09:00:00Z',
            test_case_score: null,
            coding_passed_tests: null,
            coding_total_tests: null,
            coding_status: null,
            coding_submissions_count: 0,
          },
        ],
      },
    });
    assert.equal(withTz?.interview_timezone, 'UTC+05:30');
    assert.equal(withTz?.applicants[0].latest_interview_id, 15);

    // Malformed interviews payload rejected
    assert.equal(parseRecruiterInterviewsResponse({ success: false, data: [] }), null);
    assert.equal(parseRecruiterInterviewsResponse({ success: true, data: [{ interview_id: 0 }] }), null);

    // Decision, schedule, reschedule, result parsers
    assert.deepEqual(
      parseRecruiterDecisionResponse(
        { success: true, message: 'Recorded.', data: { application_id: 10, decision: 'interview' } },
        'interview'
      ),
      { application_id: 10, decision: 'interview', message: 'Recorded.' }
    );
    // Rejects mismatched decision echo
    assert.equal(
      parseRecruiterDecisionResponse(
        { success: true, data: { application_id: 10, decision: 'reject' } },
        'interview'
      ),
      null
    );

    assert.deepEqual(
      parseInterviewScheduleResponse({
        interview_id: 22,
        meeting_link: 'https://meet.jit.si/NextGenRecruit_10_tok',
        scheduled_time: '2026-12-28 10:00',
        questions_generated: 6,
      }),
      {
        interview_id: 22,
        meeting_link: 'https://meet.jit.si/NextGenRecruit_10_tok',
        scheduled_time: '2026-12-28 10:00',
        questions_generated: 6,
      }
    );
    assert.equal(parseInterviewScheduleResponse({ interview_id: 0 }), null);

    assert.deepEqual(
      parseInterviewRescheduleResponse({
        success: true,
        message: 'Interview rescheduled.',
        data: { application_id: 10, interview_id: 22, scheduled_time: '2026-12-29 11:00' },
      }),
      {
        application_id: 10,
        interview_id: 22,
        scheduled_time: '2026-12-29 11:00',
        message: 'Interview rescheduled.',
      }
    );
    assert.equal(parseInterviewRescheduleResponse({ success: true, data: {} }), null);

    assert.deepEqual(
      parseInterviewResultResponse(
        { success: true, message: 'Saved.', data: { application_id: 10, decision: 'selected' } },
        'selected'
      ),
      { application_id: 10, decision: 'selected', message: 'Saved.' }
    );
    assert.equal(
      parseInterviewResultResponse(
        { success: true, data: { application_id: 10, decision: 'rejected' } },
        'selected'
      ),
      null
    );
  });

  it('normalizes HTTP 409 conflicts and uncertain network outcomes safely', () => {
    for (const ctx of [
      'decision_mutation',
      'interview_schedule',
      'interview_reschedule',
      'interview_result',
    ]) {
      const conflict = formatRecruiterApiError(
        makeRecruiterAxiosError(409, { detail: 'Conflict' }),
        ctx
      );
      assert.equal(conflict.status, 409);
      assert.equal(conflict.isConflict, true);
      assert.match(conflict.message, /no action was replayed/i);

      const uncertain = formatRecruiterApiError(
        makeRecruiterAxiosError(null, undefined, 'ECONNABORTED', 'timeout of 30000ms exceeded'),
        ctx
      );
      assert.equal(uncertain.isUncertainOutcome, true);
      assert.match(uncertain.message, /may already have been recorded/i);

      const server500 = formatRecruiterApiError(
        makeRecruiterAxiosError(500, { detail: 'Internal error' }),
        ctx
      );
      assert.equal(server500.status, 500);
      assert.equal(server500.isUncertainOutcome, true);
      assert.match(server500.message, /could not confirm/i);
    }

    // profile_save & job_create 5xx also marked uncertain
    assert.equal(
      formatRecruiterApiError(makeRecruiterAxiosError(502, {}), 'profile_save').isUncertainOutcome,
      true
    );
    assert.equal(
      formatRecruiterApiError(makeRecruiterAxiosError(503, {}), 'job_create').isUncertainOutcome,
      true
    );

    const notFound = formatRecruiterApiError(
      makeRecruiterAxiosError(404, { detail: 'Interview not found.' }),
      'interview_reschedule'
    );
    assert.equal(notFound.status, 404);
    assert.match(notFound.message, /No matching interview record/i);
  });

  it('scopes Post Job uncertain-outcome guard strictly by user_id with zero form data', () => {
    const map = new Map();
    const store = {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
      removeItem: (k) => map.delete(k),
    };

    assert.equal(readUncertainJobSubmitState(10, store), null);
    assert.equal(markUncertainJobListReviewed(10, store, '2026-12-21T18:00:00.000Z'), null);

    const recorded = recordUncertainJobSubmit(10, store, '2026-12-21T17:55:00.000Z');
    assert.deepEqual(recorded, {
      recordedAt: '2026-12-21T17:55:00.000Z',
      jobsListReviewedAt: null,
    });
    assert.equal(map.size, 1);

    // Account switching isolation: user 20 cannot see user 10's lock
    assert.equal(readUncertainJobSubmitState(20, store), null);
    // Stored payload contains only metadata timestamps (no form fields)
    const serialized = [...map.values()][0];
    assert.deepEqual(Object.keys(JSON.parse(serialized)).sort(), [
      'jobsListReviewedAt',
      'recordedAt',
    ]);

    const reviewed = markUncertainJobListReviewed(10, store, '2026-12-21T18:02:00.000Z');
    assert.deepEqual(reviewed, {
      recordedAt: '2026-12-21T17:55:00.000Z',
      jobsListReviewedAt: '2026-12-21T18:02:00.000Z',
    });

    // Malformed entry ignored safely
    store.setItem('nextgen.recruiter.job_submit_uncertain.v1:30', '{bad-json');
    assert.equal(readUncertainJobSubmitState(30, store), null);

    clearUncertainJobSubmitState(10, store);
    assert.equal(readUncertainJobSubmitState(10, store), null);
  });

  it('isolates CandidatePerformance preview fixtures out of live recruiter module (guardrail)', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const liveSrc = fs.readFileSync(path.join(root, 'src/pages/recruiter/CandidatePerformance.tsx'), 'utf8');
    const layoutSrc = fs.readFileSync(path.join(root, 'src/components/recruiter/RecruiterLayout.tsx'), 'utf8');
    const previewSrc = fs.readFileSync(path.join(root, 'src/pages/recruiter/CandidatePerformancePreview.tsx'), 'utf8');

    assert.ok(!liveSrc.includes('Sarah Jenkins'), 'live CandidatePerformance must not contain preview name');
    assert.ok(!liveSrc.includes('RecruiterDataContext') && !liveSrc.includes('useRecruiterData'), 'live CandidatePerformance must not import preview context');
    assert.ok(previewSrc.includes('View Sarah Jenkins sample review'), 'preview component must preserve original sample label');
    assert.ok(layoutSrc.includes('CandidatePerformancePreview'), 'preview route must load isolated preview module');
    assert.ok(!layoutSrc.includes("import('../../pages/recruiter/CandidatePerformance')"), 'preview bundle must not import live module');
  });

  it('handles Unknown legacy job statuses and recruiter text AI review contracts safely', () => {
    const dash = parseRecruiterDashboardResponse({
      has_profile: true,
      recruiter_name: 'Rec',
      total_jobs_posted: 3,
      total_applicants: 0,
      shortlisted_candidates: 0,
      interviews_scheduled: 0,
      selected_candidates: 0,
      stage_counts: { Pending: 0, 'ATS Passed': 0, Shortlisted: 0, Selected: 0, Rejected: 0 },
      job_status_counts: { 'Pending Approval': 1, Approved: 1, Rejected: 0, Closed: 0, Unknown: 1 },
    });
    assert.equal(dash?.job_status_counts.Unknown, 1);
    assert.deepEqual(getJobStatusDisplay('Unknown'), {
      label: 'Unknown',
      toneClass: 'text-text-muted',
      isKnown: false,
    });
    assert.equal(
      parseRecruiterDashboardResponse({
        has_profile: true,
        recruiter_name: 'Rec',
        total_jobs_posted: 1,
        total_applicants: 0,
        shortlisted_candidates: 0,
        interviews_scheduled: 0,
        selected_candidates: 0,
        stage_counts: { Pending: 0, 'ATS Passed': 0, Shortlisted: 0, Selected: 0, Rejected: 0 },
        job_status_counts: { 'Pending Approval': 0, Approved: 0, Rejected: 0, Closed: 0, Unknown: -1 },
      }),
      null
    );

    const sessions = parseRecruiterAiSessionsResponse({
      success: true,
      total: 1,
      sessions: [
        {
          session_id: 7,
          application_id: 12,
          job_id: 3,
          status: 'completed',
          total_questions: 2,
          max_questions: 2,
          recruiter_decision: null,
          created_at: '2026-12-22 10:00:00',
          trust_score: 10,
          hiring_signal: 'Do Not Hire',
        },
      ],
    });
    assert.equal(sessions?.length, 1);
    assert.equal('trust_score' in sessions[0], false);
    assert.equal('hiring_signal' in sessions[0], false);

    const detail = parseRecruiterAiDetailResponse({
      success: true,
      session_id: 7,
      status: 'completed',
      total_answers: 2,
      evaluated_answers: 1,
      evaluation_coverage: 'partial',
      recruiter_decision: null,
      answers: [
        {
          question_number: 1,
          question: 'Q1?',
          question_type: 'technical',
          transcript: 'A1',
          evaluation_available: true,
          scores: { overall: 0 },
          time_used_s: 45,
          time_expired: true,
        },
        {
          question_number: 2,
          question: 'Q2?',
          question_type: 'behavioral',
          transcript: 'A2',
          evaluation_available: false,
        },
      ],
    });
    assert.equal(detail?.evaluation_coverage, 'partial');
    assert.equal(detail?.answers[0].evaluation_available, true);
    assert.equal(detail?.answers[1].evaluation_available, false);
    assert.equal('scores' in detail.answers[0], false);
    assert.equal('time_used_s' in detail.answers[0], false);

    assert.deepEqual(
      parseRecruiterAiDecisionResponse(
        { success: true, session_id: 7, decision: 'selected', message: 'Recorded.' },
        'selected'
      ),
      { session_id: 7, decision: 'selected', message: 'Recorded.' }
    );
    assert.equal(
      parseRecruiterAiDecisionResponse(
        { success: true, session_id: 7, decision: 'rejected' },
        'selected'
      ),
      null
    );
  });
});
