import React, { useEffect, useState } from 'react';
import { Save, Upload, CheckCircle, AlertCircle } from 'lucide-react';
import api from '../../services/api';

const ApplicantProfile = () => {
  const [formData, setFormData] = useState({
    education: '', skills: '', certifications: '', experience: ''
  });
  const [resumeFile, setResumeFile] = useState(null);
  const [hasProfile, setHasProfile] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  useEffect(() => {
    api.get('/applicant/profile')
      .then(res => {
        const d = res.data.data;
        if (d) {
          setHasProfile(true);
          setFormData({
            education: d.education || '',
            skills: d.skills || '',
            certifications: d.certifications || '',
            experience: d.experience || ''
          });
        }
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (hasProfile) {
        await api.put('/applicant/profile', formData);
      } else {
        await api.post('/applicant/profile', formData);
        setHasProfile(true);
      }
      showToast('Profile saved successfully!');
    } catch (err) {
      showToast(err.response?.data?.detail || 'Failed to save profile', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResumeUpload = async () => {
    if (!resumeFile) return showToast('Please select a PDF file first', 'error');
    if (!hasProfile) return showToast('Save your profile first before uploading a resume', 'error');
    const fd = new FormData();
    fd.append('file', resumeFile);
    try {
      await api.post('/applicant/upload-resume', fd, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      showToast('Resume uploaded successfully!');
    } catch (err) {
      showToast(err.response?.data?.detail || 'Failed to upload resume', 'error');
    }
  };

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
    </div>
  );

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="page-title">My Profile</h1>
        <p className="page-subtitle">Complete your profile to improve your ATS match rate.</p>
      </div>

      {toast && (
        <div className={`toast-${toast.type === 'success' ? 'success' : 'error'} flex items-center gap-3`}>
          {toast.type === 'success' ? <CheckCircle size={18} /> : <AlertCircle size={18} />}
          {toast.msg}
        </div>
      )}

      <div className="card-dark p-6 md:p-8">
        <form onSubmit={handleSave} className="space-y-6">
          <div>
            <label className="block text-sm font-semibold text-text mb-1.5">Qualification / Education</label>
            <input
              type="text"
              required
              placeholder="e.g., B.Tech Computer Science, IIT Delhi"
              className="input-dark"
              value={formData.education}
              onChange={e => setFormData({ ...formData, education: e.target.value })}
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-text mb-1.5">Skills (comma separated)</label>
            <input
              type="text"
              required
              placeholder="e.g., React, Python, Machine Learning"
              className="input-dark"
              value={formData.skills}
              onChange={e => setFormData({ ...formData, skills: e.target.value })}
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-text mb-1.5">Certifications</label>
            <input
              type="text"
              placeholder="e.g., AWS Certified, Google ML Professional"
              className="input-dark"
              value={formData.certifications}
              onChange={e => setFormData({ ...formData, certifications: e.target.value })}
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-text mb-1.5">Years of Experience</label>
            <select
              required
              className="select-dark"
              value={formData.experience}
              onChange={e => setFormData({ ...formData, experience: e.target.value })}
            >
              <option value="">Select experience...</option>
              <option value="Fresher">0-1 Years (Fresher)</option>
              <option value="1-3 Years">1-3 Years</option>
              <option value="3-5 Years">3-5 Years</option>
              <option value="5+ Years">5+ Years</option>
            </select>
          </div>

          <div className="flex justify-end pt-4 border-t border-default">
            <button
              type="submit"
              disabled={saving}
              className="btn-primary"
            >
              {saving ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <Save size={18} />}
              {hasProfile ? 'Update Profile' : 'Save Profile'}
            </button>
          </div>
        </form>
      </div>

      {/* Resume Upload Section */}
      <div className="card-dark p-6">
        <h2 className="text-lg font-bold text-text mb-4">Upload Resume</h2>
        <div className="flex flex-col sm:flex-row gap-4">
          <input
            type="file"
            accept=".pdf"
            className="block w-full text-sm text-text-2 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:bg-primary/20 file:text-primary file:font-semibold hover:file:bg-primary/30 cursor-pointer flex-1"
            onChange={e => setResumeFile(e.target.files[0])}
          />
          <button
            type="button"
            onClick={handleResumeUpload}
            className="btn-success shrink-0"
          >
            <Upload size={18} />
            Upload PDF
          </button>
        </div>
        <p className="text-xs text-muted mt-3">PDF only. Your resume is used for ATS scoring when you apply to jobs.</p>
      </div>
    </div>
  );
};

export default ApplicantProfile;
