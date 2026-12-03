import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import {
  BookOpen,
  Plus,
  Search,
  Edit2,
  Trash2,
  X,
  Filter,
  Check,
  ChevronDown,
} from 'lucide-react';
import { planSubjectAdds, type ExamSubject } from '../../lib/examSubjects';
import { examKeyOf } from '../student-portal/tabs/classes/utils/practice';
import { ModernSelect } from '../ui/ModernSelect';

export interface SubjectEntry {
  id: string;
  name: string;
  department: 'General' | 'Science' | 'Commercial' | 'Arts';
  description: string;
}

const DEFAULT_SUBJECT_ENTRIES: SubjectEntry[] = [
  {
    id: 'sub-1',
    name: 'Use of English',
    department: 'General',
    description: 'Comprehension, Lexis & Structure, Oral Forms, Concord, and Idiomatic Expressions.',
  },
  {
    id: 'sub-2',
    name: 'General Mathematics',
    department: 'General',
    description: 'Number & Numeration, Algebraic Processes, Trigonometry, Calculus, and Statistics.',
  },
  {
    id: 'sub-3',
    name: 'Physics',
    department: 'Science',
    description: 'Mechanics, Thermal Energy, Wave Motion & Optics, Electricity & Magnetism, Modern Physics.',
  },
  {
    id: 'sub-4',
    name: 'Chemistry',
    department: 'Science',
    description: 'Particulate Nature of Matter, Stoichiometry, Periodicity, Organic Chemistry, Electrochemistry.',
  },
  {
    id: 'sub-5',
    name: 'Biology',
    department: 'Science',
    description: 'Cell Biology, Nutrition, Internal Transport Systems, Genetics, Ecology, and Evolution.',
  },
  {
    id: 'sub-6',
    name: 'Further Mathematics',
    department: 'Science',
    description: 'Pure Mathematics, Coordinate Geometry, Vectors, Differential Equations, and Statics.',
  },
  {
    id: 'sub-7',
    name: 'Economics',
    department: 'Commercial',
    description: 'Basic Economic Principles, Demand & Supply, National Income Accounting, Public Finance, and Banking.',
  },
  {
    id: 'sub-8',
    name: 'Financial Accounting',
    department: 'Commercial',
    description: 'Principles of Double Entry, Final Accounts, Partnership Accounts, Company Accounts, and Auditing.',
  },
  {
    id: 'sub-9',
    name: 'Commerce',
    department: 'Commercial',
    description: 'Home & Foreign Trade, Aids to Trade, Banking & Finance, Capital Markets, Business Law.',
  },
  {
    id: 'sub-10',
    name: 'Literature in English',
    department: 'Arts',
    description: 'African & Non-African Prose, Poetic forms, Dramatic literary analysis, and Critical evaluation.',
  },
  {
    id: 'sub-11',
    name: 'Government',
    department: 'Arts',
    description: 'Theory of the State, Constitutions, Pre-colonial Administration, Nigerian Federalism, and Foreign Policy.',
  },
  {
    id: 'sub-12',
    name: 'Christian Religious Studies (CRS)',
    department: 'Arts',
    description: 'Old & New Testament themes, Faith and Christian living, Selected Epistles, and Contemporary Ethics.',
  },
  {
    id: 'sub-13',
    name: 'Islamic Religious Studies (IRS)',
    department: 'Arts',
    description: 'Tawheed, Fiqh, Hadith studies, Sirah of the Holy Prophet, and Islamic Social Ethics.',
  },
  {
    id: 'sub-14',
    name: 'Geography',
    department: 'Commercial',
    description: 'Physical Geography, Regional Geography of Nigeria, Map Reading, Climatology, and Human Settlements.',
  },
];

export const SubjectsManager: React.FC = () => {
  const { students, subjects, addSubject, updateSubject, deleteSubject, addToast, programmes } = useApp();

  const [selectedDept, setSelectedDept] = useState<string>('All');
  const [search, setSearch] = useState<string>('');
  const [showModal, setShowModal] = useState<boolean>(false);
  const [editingSubject, setEditingSubject] = useState<SubjectEntry | null>(null);

  const [formData, setFormData] = useState({
    name: '',
    department: 'General' as SubjectEntry['department'],
    description: '',
  });

  // BATCH 133: the exam registry's centralised subject lists. The TOS admin
  // maintains one list per exam; this screen lets the facility tick from the
  // right list instead of typing subjects one by one. The registry read is
  // public, so no auth dance: fetch once on mount.
  const [registry, setRegistry] = useState<Array<{ name: string; subjects: ExamSubject[] }>>([]);
  const [regLoading, setRegLoading] = useState(false);
  const [regOpen, setRegOpen] = useState('');
  const [regPicks, setRegPicks] = useState<Record<string, string[]>>({});
  const [regAdded, setRegAdded] = useState('');

  useEffect(() => {
    let alive = true;
    setRegLoading(true);
    fetch('/api/public/exam-registry')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('registry load failed'))))
      .then((d) => {
        if (alive && d?.ok && Array.isArray(d.exams)) setRegistry(d.exams);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setRegLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const registrySubjectsFor = (name: string): ExamSubject[] => {
    const key = examKeyOf(name);
    const hit = registry.find((e) => examKeyOf(e.name) === key);
    return hit?.subjects || [];
  };

  const activeExamProgrammes = (programmes || []).filter((p) => p.status !== 'Archived');

  const toggleRegPick = (examKey: string, subjectName: string) => {
    setRegPicks((cur) => {
      const picked = cur[examKey] || [];
      const next = picked.includes(subjectName) ? picked.filter((n) => n !== subjectName) : [...picked, subjectName];
      return { ...cur, [examKey]: next };
    });
  };

  const addPicked = (progName: string) => {
    const examKey = examKeyOf(progName);
    const list = registrySubjectsFor(progName);
    const picks = regPicks[examKey] || [];
    const plan = planSubjectAdds(list, (subjects || []).map((s) => s.name), picks);
    if (!plan.toAdd.length) return;
    plan.toAdd.forEach((sub) => {
      // Batch 145: silent here. The summary pop-up below is the only
      // confirmation, so importing from the registry never stacks a toast
      // per subject on top of it.
      addSubject({
        name: sub.name.toUpperCase(),
        department: sub.department as SubjectEntry['department'],
        description: '',
      }, { silent: true });
    });
    setRegPicks((cur) => ({ ...cur, [examKey]: [] }));
    setRegAdded(examKey);
    window.setTimeout(() => setRegAdded(''), 1500);
    addToast({
      type: 'success',
      title: 'Subjects Added',
      description: `${plan.toAdd.length} subject${plan.toAdd.length === 1 ? '' : 's'} added from the ${progName} registry list.`,
    });
  };

  // Calculate Most Registered Subject
  const getMostRegistered = () => {
    const counts: Record<string, number> = {};
    (students || []).forEach((s) => {
      (s.subjects || []).forEach((subName) => {
        counts[subName] = (counts[subName] || 0) + 1;
      });
    });
    let most = 'None yet';
    let max = 0;
    Object.entries(counts).forEach(([name, count]) => {
      if (count > max) {
        max = count;
        most = name;
      }
    });
    return { name: most, count: max };
  };

  const mostRegistered = getMostRegistered();

  const filteredSubjects = (subjects || []).filter((s) => {
    const matchesDept = selectedDept === 'All' || s.department === selectedDept;
    const matchesSearch =
      !search ||
      s.name.toLowerCase().includes(search.toLowerCase()) ||
      (s.description && s.description.toLowerCase().includes(search.toLowerCase()));
    return matchesDept && matchesSearch;
  });

  const handleOpenAdd = () => {
    setEditingSubject(null);
    setFormData({
      name: '',
      department: 'General',
      description: '',
    });
    setShowModal(true);
  };

  const handleOpenEdit = (subject: SubjectEntry) => {
    setEditingSubject(subject);
    setFormData({
      name: subject.name,
      department: subject.department,
      description: subject.description || '',
    });
    setShowModal(true);
  };

  const [confirmDelete, setConfirmDelete] = useState<{ id: string; name: string } | null>(null);

  const handleDelete = (id: string, name: string) => {
    setConfirmDelete({ id, name });
  };

  const handleConfirmDelete = () => {
    if (!confirmDelete) return;
    deleteSubject(confirmDelete.id, { silent: true });
    addToast({
      type: 'success',
      title: 'Subject Deleted',
      description: `${confirmDelete.name} has been removed.`,
    });
    setConfirmDelete(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) return;

    if (editingSubject) {
      updateSubject(editingSubject.id, {
        name: formData.name.trim().toUpperCase(),
        department: formData.department,
        description: formData.description.trim(),
      });
    } else {
      addSubject({
        name: formData.name.trim().toUpperCase(),
        department: formData.department,
        description: formData.description.trim(),
      });
    }

    setShowModal(false);
  };

  const departmentBadge = (dept: SubjectEntry['department']) => {
    switch (dept) {
      case 'Science':
        return 'bg-blue-50 text-blue-700 border-blue-200';
      case 'Commercial':
        return 'bg-amber-50 text-amber-700 border-amber-200';
      case 'Arts':
        return 'bg-purple-50 text-purple-700 border-purple-200';
      case 'General':
      default:
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    }
  };

  return (
    <div id="subjects-management-page" className="p-4 sm:p-6 md:p-8 space-y-6 max-w-7xl mx-auto animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2.5">
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Subjects
            </h2>
          </div>
          <p className="text-sm sm:text-[15px] font-bold text-slate-900 mt-1">
            Master catalog of academic disciplines taught across all tutorial tracks.
          </p>
        </div>

        <button
          onClick={handleOpenAdd}
          className="px-4 py-2.5 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg shadow-sm transition-all flex items-center justify-center space-x-1.5 shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Add Subject</span>
        </button>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 gap-4">
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex items-center space-x-4">
          <div className="w-10 h-10 rounded-full bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Subjects</p>
            <p className="text-2xl font-black text-slate-900">{subjects.length}</p>
          </div>
        </div>
        {/* No icon beside the name: the check mark used to crowd the subject
            name out on phones, so the name now gets the whole card width and
            wraps instead of truncating. */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Most Registered</p>
          <p className="text-xl font-black text-slate-900 leading-tight break-words mt-1">
            {mostRegistered.name}
          </p>
          <p className="text-[10px] text-slate-400 font-medium mt-1">By {mostRegistered.count} Candidates</p>
        </div>
      </div>

      {/* BATCH 133: pick from the exam registry */}
      <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-xs">
        <div className="flex items-center space-x-2.5">
          <div className="w-8 h-8 rounded-lg bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
            <Check className="w-4 h-4" />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-900">Pick from the exam registry</p>
            <p className="text-xs text-slate-500 mt-0.5">
              The subject list set for each exam programme. Tick what you teach, then add them to your list.
            </p>
          </div>
        </div>
        {activeExamProgrammes.length === 0 ? (
          <p className="text-xs text-slate-400 mt-3">No exam programmes yet. Set them up under Programmes, then pick your subjects here.</p>
        ) : regLoading ? (
          <p className="text-xs text-slate-400 mt-3">Loading the subject lists…</p>
        ) : (
          <div className="mt-3 space-y-2">
            {activeExamProgrammes.map((prog) => {
              const examKey = examKeyOf(prog.name);
              const list = registrySubjectsFor(prog.name);
              const picks = regPicks[examKey] || [];
              const plan = planSubjectAdds(list, (subjects || []).map((sub) => sub.name), picks);
              return (
                <div key={prog.id} className="rounded-xl border border-slate-200 overflow-hidden">
                  <button
                    onClick={() => setRegOpen((cur) => (cur === examKey ? '' : examKey))}
                    className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 bg-slate-50 hover:bg-slate-100 transition-colors text-left"
                  >
                    <div>
                      <p className="text-xs font-bold text-slate-900">{prog.name}</p>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        {list.length ? `${list.length} subjects on the registry list` : 'No registry subject list yet'}
                        {list.length > 0 && plan.already.length > 0 && (
                          <span className="text-emerald-600 font-bold"> · {plan.already.length} already in your subjects</span>
                        )}
                      </p>
                    </div>
                    <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${regOpen === examKey ? 'rotate-180' : ''}`} />
                  </button>
                  {regOpen === examKey && (
                    <div className="p-3 space-y-2">
                      {!list.length ? (
                        <p className="text-xs text-slate-400">
                          The registry has no subject list for {prog.name} yet, so nothing to tick. Add your subjects with the Add Subject button above.
                        </p>
                      ) : (
                        <>
                          <div className="space-y-1.5 max-h-64 overflow-y-auto">
                            {list.map((sub) => {
                              const isAdded = plan.already.includes(sub.name);
                              const isPicked = picks.includes(sub.name) || isAdded;
                              return (
                                <label
                                  key={sub.name}
                                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left ${isAdded ? 'border-emerald-200 bg-emerald-50/70' : 'border-slate-200 bg-white hover:bg-orange-50/50'} cursor-pointer`}
                                >
                                  <span className="flex items-center gap-2.5 min-w-0">
                                    {isAdded && <Check className="w-4 h-4 text-emerald-600 shrink-0" aria-label="Already in your subjects" />}
                                    <input
                                      type="checkbox"
                                      checked={isPicked}
                                      disabled={isAdded}
                                      onChange={() => toggleRegPick(examKey, sub.name)}
                                      className="w-4 h-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500 accent-orange-600"
                                    />
                                    <span className="text-xs font-semibold text-slate-900 truncate">{sub.name}</span>
                                  </span>
                                  {isAdded ? (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-black text-emerald-700 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded-full shrink-0">
                                      <Check className="w-3 h-3" /> Added
                                    </span>
                                  ) : (
                                    <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full shrink-0">{sub.department}</span>
                                  )}
                                </label>
                              );
                            })}
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] text-slate-400">{plan.toAdd.length} new · {plan.already.length} already added</span>
                            <button
                              onClick={() => addPicked(prog.name)}
                              disabled={!plan.toAdd.length || regAdded === examKey}
                              className={`px-3 py-1.5 text-[11px] font-bold text-white rounded-lg transition-all flex items-center gap-1.5 ${regAdded === examKey ? 'bg-emerald-600' : 'bg-orange-600 hover:bg-orange-700 disabled:opacity-50'}`}
                            >
                              {regAdded === examKey ? <Check className="w-3.5 h-3.5" /> : null}
                              {regAdded === examKey ? 'Added' : `Add ${plan.toAdd.length || ''} to your subjects`.replace('  ', ' ')}
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        {/* Department Pills */}
        <div className="flex items-center space-x-1.5 overflow-x-auto pb-1 md:pb-0 scrollbar-none">
          {['All', 'General', 'Science', 'Commercial', 'Arts'].map((dept) => (
            <button
              key={dept}
              onClick={() => setSelectedDept(dept)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
                selectedDept === dept
                  ? 'bg-orange-600 text-white shadow-2xs'
                  : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {dept === 'All' ? 'All Departments' : dept}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="relative w-full md:w-72">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search subjects..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-orange-500 shadow-2xs"
          />
        </div>
      </div>

      {/* Subjects Data Table */}
      <div className="bg-white rounded-xl border border-slate-200/90 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/75 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4 w-12">#</th>
                <th className="py-3 px-4">Subject Name</th>
                <th className="py-3 px-4">Department</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredSubjects.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-slate-400 font-medium">
                    No subjects match your query.
                  </td>
                </tr>
              ) : (
                filteredSubjects.map((sub, idx) => (
                  <tr key={sub.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-4 font-mono text-slate-400 text-[11px]">
                      {idx + 1}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center space-x-2.5">
                        <div className="w-7 h-7 rounded-lg bg-orange-50 text-orange-600 border border-orange-100 flex items-center justify-center font-bold text-xs shrink-0">
                          <BookOpen className="w-3.5 h-3.5" />
                        </div>
                        <span className="font-bold text-slate-900 text-sm">{sub.name}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${departmentBadge(
                          sub.department
                        )}`}
                      >
                        {sub.department}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        onClick={() => handleOpenEdit(sub)}
                        className="px-3 py-1.5 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors inline-flex items-center space-x-1"
                        title="View and Edit Subject"
                      >
                        <Edit2 className="w-3 h-3 text-slate-500" />
                        <span>View</span>
                      </button>
                      <button
                        onClick={() => handleDelete(sub.id, sub.name)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                        title="Delete Subject"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Delete Subject Confirmation Modal */}
      {confirmDelete && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-slate-100 animate-in fade-in zoom-in-95 text-center">
            <div className="w-14 h-14 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto mb-4">
              <Trash2 className="w-6 h-6" />
            </div>
            <h3 className="font-bold text-base text-slate-900">Delete this subject?</h3>
            <p className="text-xs text-slate-500 mt-1.5 mb-6 leading-relaxed">
              This will remove <span className="font-bold text-slate-800">{confirmDelete.name}</span> from your subjects. This cannot be undone.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => setConfirmDelete(null)}
                className="py-3 px-4 rounded-xl border border-slate-200 text-slate-700 font-bold text-sm hover:bg-slate-50 transition-all"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmDelete}
                className="py-3 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm shadow-md active:scale-95 transition-all"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Subject Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-100 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center space-x-2">
                <BookOpen className="w-5 h-5 text-orange-600" />
                <h3 className="font-bold text-base text-slate-900">
                  {editingSubject ? 'Edit Subject' : 'Add New Subject'}
                </h3>
              </div>
              <button
                onClick={() => setShowModal(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Subject Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. FURTHER MATHEMATICS"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value.toUpperCase() })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-orange-500 outline-none"
                />
              </div>

                <ModernSelect
                  label="Department *"
                  value={formData.department}
                  onChange={(val) => setFormData({ ...formData, department: val })}
                  options={[
                    { value: 'General', label: 'General' },
                    { value: 'Science', label: 'Science' },
                    { value: 'Commercial', label: 'Commercial' },
                    { value: 'Arts', label: 'Arts' }
                  ]}
                />

              <div className="flex items-center justify-end space-x-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg shadow-sm"
                >
                  {editingSubject ? 'Save Changes' : 'Add Subject'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
