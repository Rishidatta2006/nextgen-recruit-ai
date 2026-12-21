import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';

interface CodingProblem {
  id: string;
  title: string;
  topic: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  acceptance: string;
}

const initialProblems: CodingProblem[] = [
  { id: 'CQ-201', title: 'LRU Cache Implementation', topic: 'Data Structures', difficulty: 'Medium', acceptance: '52%' },
  { id: 'CQ-202', title: 'Rate Limiter Sliding Window', topic: 'System Design', difficulty: 'Hard', acceptance: '38%' },
  { id: 'CQ-203', title: 'Debounce Utility Function', topic: 'JavaScript', difficulty: 'Easy', acceptance: '74%' },
  { id: 'CQ-204', title: 'Merge Overlapping Intervals', topic: 'Algorithms', difficulty: 'Medium', acceptance: '61%' },
];

const diffClasses: Record<CodingProblem['difficulty'], string> = {
  Easy: 'text-text-muted',
  Medium: 'text-text-main',
  Hard: 'text-text-main font-semibold',
};

export default function CodingQuestions() {
  const [problems, setProblems] = useState<CodingProblem[]>(initialProblems);
  const [search, setSearch] = useState('');
  const [diffFilter, setDiffFilter] = useState<'All' | CodingProblem['difficulty']>('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('Algorithms');
  const [difficulty, setDifficulty] = useState<CodingProblem['difficulty']>('Medium');

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return problems.filter((p) => {
      const matchesSearch =
        !q || p.title.toLowerCase().includes(q) || p.topic.toLowerCase().includes(q);
      const matchesDiff = diffFilter === 'All' || p.difficulty === diffFilter;
      return matchesSearch && matchesDiff;
    });
  }, [problems, search, diffFilter]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setProblems((prev) => [
      {
        id: `CQ-${201 + problems.length}`,
        title: title.trim(),
        topic: topic.trim() || 'Algorithms',
        difficulty,
        acceptance: '—',
      },
      ...prev,
    ]);
    setTitle('');
    setModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Coding questions
          </h1>
          <p className="text-sm text-text-muted">
            Manage algorithmic and practical coding assessments for technical interviews.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover inline-flex items-center gap-1.5 whitespace-nowrap w-fit cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Add problem
        </button>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            aria-label="Search coding problems"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search problem or topic..."
            className="w-full h-10 pl-9 pr-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
          />
        </div>
        <select
          aria-label="Filter by difficulty"
          value={diffFilter}
          onChange={(e) => setDiffFilter(e.target.value as 'All' | CodingProblem['difficulty'])}
          className="w-full sm:w-44 h-10 px-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
        >
          <option value="All">All difficulties</option>
          <option value="Easy">Easy</option>
          <option value="Medium">Medium</option>
          <option value="Hard">Hard</option>
        </select>
      </div>

      <div className="bg-surface border border-border rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border bg-surface-subtle/50 text-xs font-medium text-text-muted">
                <th scope="col" className="py-3 px-5">ID</th>
                <th scope="col" className="py-3 px-5">Title</th>
                <th scope="col" className="py-3 px-5 hidden sm:table-cell">Topic</th>
                <th scope="col" className="py-3 px-5">Difficulty</th>
                <th scope="col" className="py-3 px-5 text-right hidden md:table-cell">Acceptance</th>
                <th scope="col" className="py-3 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-sm">
              {filtered.map((p) => (
                <tr key={p.id} className="hover:bg-surface-hover/40 transition-colors">
                  <td className="py-3.5 px-5 font-mono text-xs text-text-muted slashed-zero whitespace-nowrap">
                    {p.id}
                  </td>
                  <td className="py-3.5 px-5 font-medium text-text-main">{p.title}</td>
                  <td className="py-3.5 px-5 text-text-muted hidden sm:table-cell">{p.topic}</td>
                  <td className="py-3.5 px-5">
                    <span className={`text-xs font-medium ${diffClasses[p.difficulty]}`}>
                      {p.difficulty}
                    </span>
                  </td>
                  <td className="py-3.5 px-5 text-right font-mono text-text-muted hidden md:table-cell tabular-nums">
                    {p.acceptance}
                  </td>
                  <td className="py-3.5 px-5 text-right">
                    <button
                      type="button"
                      onClick={() => setProblems((prev) => prev.filter((item) => item.id !== p.id))}
                      className="text-xs font-medium text-danger hover:underline cursor-pointer whitespace-nowrap"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-problem-title"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleAdd}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-surface border border-border rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 id="add-problem-title" className="text-lg font-semibold text-text-main">
                Add coding problem
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close dialog"
                className="p-1.5 rounded-lg text-text-muted hover:text-text-main hover:bg-surface-hover cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="cq-title" className="block text-sm font-medium text-text-main">
                Title
              </label>
              <input
                id="cq-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Implement Promise.all"
                className="w-full h-10 px-3.5 rounded-lg bg-bg border border-border text-sm text-text-main focus:border-primary"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="cq-topic" className="block text-sm font-medium text-text-main">
                  Topic
                </label>
                <input
                  id="cq-topic"
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className="w-full h-10 px-3.5 rounded-lg bg-bg border border-border text-sm text-text-main"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="cq-diff" className="block text-sm font-medium text-text-main">
                  Difficulty
                </label>
                <select
                  id="cq-diff"
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as CodingProblem['difficulty'])}
                  className="w-full h-10 px-3 rounded-lg bg-bg border border-border text-sm text-text-main"
                >
                  <option value="Easy">Easy</option>
                  <option value="Medium">Medium</option>
                  <option value="Hard">Hard</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover cursor-pointer whitespace-nowrap"
              >
                Save problem
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
