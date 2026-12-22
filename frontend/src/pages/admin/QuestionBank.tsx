import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';

interface Question {
  id: string;
  prompt: string;
  category: 'Technical' | 'System Design' | 'Behavioral';
  difficulty: 'Easy' | 'Medium' | 'Hard';
}

const initialQuestions: Question[] = [
  {
    id: 'QB-101',
    prompt: 'Explain how React reconciliation determines which DOM nodes to update.',
    category: 'Technical',
    difficulty: 'Medium',
  },
  {
    id: 'QB-102',
    prompt: 'Design a notification delivery service supporting email and webhook retries.',
    category: 'System Design',
    difficulty: 'Hard',
  },
  {
    id: 'QB-103',
    prompt: 'Describe a disagreement with a teammate over architecture and how you resolved it.',
    category: 'Behavioral',
    difficulty: 'Easy',
  },
  {
    id: 'QB-104',
    prompt: 'How do you identify and fix N+1 query bottlenecks in PostgreSQL?',
    category: 'Technical',
    difficulty: 'Medium',
  },
];

const diffClasses: Record<Question['difficulty'], string> = {
  Easy: 'text-text-muted',
  Medium: 'text-text-main',
  Hard: 'text-text-main font-semibold',
};

export default function QuestionBank() {
  const [questions, setQuestions] = useState<Question[]>(initialQuestions);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | Question['category']>('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [category, setCategory] = useState<Question['category']>('Technical');
  const [difficulty, setDifficulty] = useState<Question['difficulty']>('Medium');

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
    return questions.filter((item) => {
      const matchesSearch = !q || item.prompt.toLowerCase().includes(q) || item.id.toLowerCase().includes(q);
      const matchesCat = categoryFilter === 'All' || item.category === categoryFilter;
      return matchesSearch && matchesCat;
    });
  }, [questions, search, categoryFilter]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    const next: Question = {
      id: `QB-${101 + questions.length}`,
      prompt: prompt.trim(),
      category,
      difficulty,
    };
    setQuestions((prev) => [next, ...prev]);
    setPrompt('');
    setModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Question bank
          </h1>
          <p className="text-sm text-text-muted">
            Curate structured interview prompts by topic and difficulty level.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover inline-flex items-center gap-1.5 whitespace-nowrap w-fit cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Add question
        </button>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            aria-label="Search interview questions"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search prompts or ID..."
            className="w-full h-10 pl-9 pr-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
          />
        </div>
        <select
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as 'All' | Question['category'])}
          className="w-full sm:w-48 h-10 px-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
        >
          <option value="All">All categories</option>
          <option value="Technical">Technical</option>
          <option value="System Design">System Design</option>
          <option value="Behavioral">Behavioral</option>
        </select>
      </div>

      <div className="bg-surface border border-border rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border bg-surface-subtle/50 text-xs font-medium text-text-muted">
                <th className="py-3 px-5">ID</th>
                <th className="py-3 px-5">Prompt</th>
                <th className="py-3 px-5 hidden sm:table-cell">Category</th>
                <th className="py-3 px-5">Difficulty</th>
                <th className="py-3 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-sm">
              {filtered.map((q) => (
                <tr key={q.id} className="hover:bg-surface-hover/40 transition-colors">
                  <td className="py-3.5 px-5 font-mono text-xs text-text-muted whitespace-nowrap tabular-nums">
                    {q.id}
                  </td>
                  <td className="py-3.5 px-5 text-text-main max-w-xl">{q.prompt}</td>
                  <td className="py-3.5 px-5 text-text-muted hidden sm:table-cell whitespace-nowrap">
                    {q.category}
                  </td>
                  <td className="py-3.5 px-5">
                    <span className={`text-xs font-medium ${diffClasses[q.difficulty]}`}>
                      {q.difficulty}
                    </span>
                  </td>
                  <td className="py-3.5 px-5 text-right">
                    <button
                      type="button"
                      onClick={() => setQuestions((prev) => prev.filter((item) => item.id !== q.id))}
                      className="text-xs font-medium text-danger hover:underline cursor-pointer"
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
          aria-labelledby="add-question-title"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleAdd}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-surface border border-border rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 id="add-question-title" className="text-lg font-semibold text-text-main">
                Add interview question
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
              <label htmlFor="qb-prompt" className="block text-sm font-medium text-text-main">
                Prompt
              </label>
              <textarea
                id="qb-prompt"
                required
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Write the interview question..."
                className="w-full px-3.5 py-2.5 rounded-lg bg-bg border border-border text-sm text-text-main focus:border-primary"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="qb-cat" className="block text-sm font-medium text-text-main">
                  Category
                </label>
                <select
                  id="qb-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as Question['category'])}
                  className="w-full h-10 px-3 rounded-lg bg-bg border border-border text-sm text-text-main"
                >
                  <option value="Technical">Technical</option>
                  <option value="System Design">System Design</option>
                  <option value="Behavioral">Behavioral</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="qb-diff" className="block text-sm font-medium text-text-main">
                  Difficulty
                </label>
                <select
                  id="qb-diff"
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as Question['difficulty'])}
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
                className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover cursor-pointer"
              >
                Save question
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
