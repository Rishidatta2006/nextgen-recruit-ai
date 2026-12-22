import { Link } from 'react-router-dom';
import { FileCheck2, MessageSquareText, BarChart3, ShieldCheck } from 'lucide-react';
import { Navigation } from '../components/Navigation';
import { Footer } from '../components/Footer';
import { ParticleBackground } from '../components/ParticleBackground';
import { isPublicPortfolioDemoEnabled } from '../lib/demoMode';
import { StatusLabel } from '../components/applicant/StatusBadge';

const samplePipeline = [
  {
    name: 'Sarah Jenkins',
    role: 'Senior Frontend Engineer',
    stage: 'Interview scheduled',
    score: 94,
  },
  {
    name: 'Marcus Chen',
    role: 'Product Designer',
    stage: 'Shortlisted',
    score: 88,
  },
  {
    name: 'Elena Rodriguez',
    role: 'UX Researcher',
    stage: 'Resume reviewed',
    score: 91,
  },
  {
    name: 'David Kim',
    role: 'DevOps Engineer',
    stage: 'Offer review',
    score: 86,
  },
];

const capabilities = [
  {
    icon: FileCheck2,
    title: 'Structured resume evaluation',
    description:
      'Compare applicant resumes against job requirements using consistent criteria and clear skill coverage notes.',
  },
  {
    icon: MessageSquareText,
    title: 'Guided technical interviews',
    description:
      'Keep interview prompts aligned to each role so evaluators can review responses with comparable context.',
  },
  {
    icon: BarChart3,
    title: 'Pipeline visibility',
    description:
      'Track candidates across hiring stages from initial submission through final review inside one workspace.',
  },
  {
    icon: ShieldCheck,
    title: 'Role-based oversight',
    description:
      'Separate views for applicants, recruiters, and administrators keep job approvals, question banks, and access organized.',
  },
];

const workflowStages = [
  {
    step: 'Submit',
    detail: 'Candidates apply for available positions.',
  },
  {
    step: 'Screen',
    detail: 'Recruiters review qualifications against job requirements.',
  },
  {
    step: 'Interview',
    detail: 'Shortlisted candidates complete the available interview or assessment workflow.',
  },
  {
    step: 'Decide',
    detail: 'Recruiters review results and make hiring decisions.',
  },
];

const workspaces = [
  {
    title: 'Applicant Portal',
    description:
      'Browse available positions, maintain your profile and resume, track application status, and access scheduled interviews.',
    to: '/applicant/dashboard',
    action: 'Open applicant portal',
  },
  {
    title: 'Recruiter Portal',
    description:
      'Post job openings, move candidates through pipeline stages, review interview evaluations, and manage your company profile.',
    to: '/recruiter/dashboard',
    action: 'Open recruiter portal',
  },
];

export default function Home() {
  return (
    <div className="min-h-screen bg-bg text-text-main flex flex-col relative">
      {/* Preserved 3D-parallax particle network background */}
      <ParticleBackground />
      <Navigation />

      <main className="flex-1 pt-16 relative z-10">
        {/* Hero */}
        <section id="overview" className="scroll-mt-16">
          <div className="max-w-7xl mx-auto px-6 py-16 sm:py-20 lg:py-24 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-5 space-y-6">
              <h1 className="text-3xl sm:text-4xl lg:text-[46px] font-bold tracking-[-0.025em] text-text-main leading-[1.12]">
                Structured recruitment
                <br className="hidden sm:inline" /> from application to
                <br className="hidden sm:inline" /> final offer
              </h1>
              <p className="text-base text-text-muted leading-relaxed max-w-[46ch]">
                Manage job applications, review candidate qualifications, conduct structured interviews, and track hiring decisions in one platform.
              </p>
              <div className="pt-1 flex flex-wrap items-center gap-3">
                <Link
                  to={isPublicPortfolioDemoEnabled() ? '/__preview' : '/login'}
                  className="inline-flex items-center justify-center h-11 px-6 text-sm font-semibold rounded-lg bg-primary text-primary-fg hover:bg-primary-hover transition-colors whitespace-nowrap"
                >
                  {isPublicPortfolioDemoEnabled() ? 'Explore Interactive Demo' : 'Get started'}
                </Link>
              </div>
            </div>

            {/* Candidate Pipeline Preview — clean accessible table */}
            <div className="lg:col-span-7">
              <div className="bg-surface/95 backdrop-blur-sm border border-border rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-border flex items-center justify-between gap-4 bg-surface-subtle/60">
                  <h2 className="text-sm font-semibold text-text-main">
                    Candidate pipeline preview
                  </h2>
                  <span className="text-xs font-mono text-text-muted shrink-0">
                    Sample data
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-border bg-surface-subtle/30 text-xs font-medium text-text-muted">
                        <th scope="col" className="py-2.5 px-5">
                          Candidate
                        </th>
                        <th scope="col" className="py-2.5 px-4 hidden sm:table-cell">
                          Stage
                        </th>
                        <th scope="col" className="py-2.5 px-5 text-right whitespace-nowrap">
                          Match
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border text-sm">
                      {samplePipeline.map((candidate) => (
                        <tr
                          key={candidate.name}
                          className="hover:bg-surface-hover/40 transition-colors"
                        >
                          <td className="py-3.5 px-5">
                            <div className="font-semibold text-text-main leading-snug">
                              {candidate.name}
                            </div>
                            <div className="text-xs text-text-muted mt-0.5 leading-snug">
                              {candidate.role}
                            </div>
                            <div className="mt-1 sm:hidden">
                              <StatusLabel status={candidate.stage} />
                            </div>
                          </td>
                          <td className="py-3.5 px-4 hidden sm:table-cell align-middle">
                            <StatusLabel status={candidate.stage} />
                          </td>
                          <td className="py-3.5 px-5 text-right align-middle whitespace-nowrap">
                            <span className="font-mono font-semibold text-text-main tabular-nums">
                              {candidate.score}%
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="px-5 py-3 bg-surface-subtle/40 border-t border-border text-xs text-text-muted">
                  Illustrative sample records for preview only; percentages do not represent verified model output.
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Capabilities — asymmetric intro + clean 2x2 hairline grid */}
        <section className="max-w-7xl mx-auto px-6 py-16 sm:py-20 lg:py-24 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12">
          <div className="lg:col-span-4 space-y-3">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main leading-tight">
              Built for clear hiring decisions
            </h2>
            <p className="text-sm sm:text-base text-text-muted leading-relaxed max-w-[38ch]">
              Each stage records structured, reviewable details so teams evaluate candidates against role requirements.
            </p>
          </div>
          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-8">
            {capabilities.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="pt-5 border-t border-border space-y-2.5"
                >
                  <div className="flex items-center gap-2.5">
                    <Icon className="w-[18px] h-[18px] text-primary shrink-0" strokeWidth={1.75} />
                    <h3 className="text-base font-semibold text-text-main">
                      {item.title}
                    </h3>
                  </div>
                  <p className="text-sm text-text-muted leading-relaxed">
                    {item.description}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Workflow — horizontal progression on desktop, vertical rail on mobile */}
        <section
          id="workflow"
          className="scroll-mt-16 bg-surface/60 backdrop-blur-[2px]"
        >
          <div className="max-w-7xl mx-auto px-6 py-16 sm:py-20">
            <div className="max-w-2xl mb-12 space-y-2">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
                How the workflow runs
              </h2>
              <p className="text-sm sm:text-base text-text-muted leading-relaxed">
                A four-stage sequence shared by candidates and recruiting teams.
              </p>
            </div>

            <ol className="relative grid grid-cols-1 lg:grid-cols-4 gap-8 lg:gap-6">
              {/* Vertical rail for mobile / tablet */}
              <div
                className="lg:hidden absolute left-[7px] top-3 bottom-3 w-px bg-border"
                aria-hidden="true"
              />
              {workflowStages.map((stage, index) => (
                <li
                  key={stage.step}
                  className="relative pl-8 lg:pl-0 flex flex-col"
                >
                  <div className="flex items-center mb-3.5">
                    <span
                      className={`w-[15px] h-[15px] rounded-full border-2 shrink-0 absolute left-0 top-1 lg:static ${
                        index === workflowStages.length - 1
                          ? 'bg-primary border-primary'
                          : 'bg-bg border-primary'
                      }`}
                      aria-hidden="true"
                    />
                    {index < workflowStages.length - 1 && (
                      <span
                        className="hidden lg:block h-px bg-border flex-1 ml-3"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  <h3 className="text-base font-semibold text-text-main">
                    {stage.step}
                  </h3>
                  <p className="mt-1.5 text-sm text-text-muted leading-relaxed max-w-[30ch]">
                    {stage.detail}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Role Workspaces */}
        <section id="portals" className="scroll-mt-16 max-w-7xl mx-auto px-6 py-16 sm:py-20 lg:py-24">
          <div className="max-w-2xl mb-10 space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
              Dedicated workspace for each role
            </h2>
            <p className="text-sm sm:text-base text-text-muted leading-relaxed">
              Separate interfaces for applicants and recruiters, with role-based access for platform administration.
            </p>
          </div>
          <div className="border-t border-border divide-y divide-border">
            {workspaces.map((ws) => (
              <div
                key={ws.title}
                className="py-7 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="max-w-2xl space-y-1.5">
                  <h3 className="text-lg font-semibold text-text-main">{ws.title}</h3>
                  <p className="text-sm text-text-muted leading-relaxed">{ws.description}</p>
                </div>
                <Link
                  to={
                    isPublicPortfolioDemoEnabled() && ws.to.startsWith('/')
                      ? `/__preview${ws.to}`
                      : ws.to
                  }
                  className="inline-flex items-center justify-center h-10 px-4 text-sm font-medium border border-border bg-surface text-text-main hover:bg-surface-hover rounded-lg transition-colors whitespace-nowrap shrink-0 w-fit"
                >
                  {ws.action}
                </Link>
              </div>
            ))}
          </div>
        </section>

        {/* Closing CTA */}
        <section className="bg-surface-subtle/50 backdrop-blur-[2px]">
          <div className="max-w-7xl mx-auto px-6 py-14 sm:py-16 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-1.5">
              <h2 className="text-2xl font-bold tracking-tight text-text-main">
                Ready to organize your hiring process?
              </h2>
              <p className="text-sm text-text-muted leading-relaxed">
                {isPublicPortfolioDemoEnabled()
                  ? 'Explore the interactive Applicant, Recruiter, and Admin portals using synthetic portfolio data.'
                  : 'Sign in or create an applicant or recruiter account to access NEXTGEN-RECRUIT.'}
              </p>
            </div>
            <div className="shrink-0">
              <Link
                to={isPublicPortfolioDemoEnabled() ? '/__preview' : '/login'}
                className="inline-flex items-center justify-center h-11 px-6 text-sm font-semibold bg-primary text-primary-fg hover:bg-primary-hover rounded-lg transition-colors whitespace-nowrap"
              >
                {isPublicPortfolioDemoEnabled() ? 'Explore Interactive Demo' : 'Get started'}
              </Link>
            </div>
          </div>
        </section>
      </main>

      <div className="relative z-10">
        <Footer />
      </div>
    </div>
  );
}
