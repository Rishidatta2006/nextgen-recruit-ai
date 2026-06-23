import React, { useEffect, useState } from 'react';
import { Building, AlertCircle, Save, CheckCircle2 } from 'lucide-react';
import api from '../../services/api';

const CompanyProfile = () => {
  const [formData, setFormData] = useState({ company_name: '', company_email: '', company_size: '' });
  const [status, setStatus] = useState('new'); // new, pending_verification, approved, rejected
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  useEffect(() => {
    api.get('/recruiter/profile')
      .then(res => {
        const d = res.data.data;
        if (d) {
          setFormData({ company_name: d.company_name, company_email: d.company_email || '', company_size: d.company_size || '' });
          setStatus(d.verification_status);
        }
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (status === 'new') {
        await api.post('/recruiter/profile', formData);
        setStatus('pending_verification');
        showToast('Profile submitted for admin verification!');
      } else {
        await api.put('/recruiter/profile', formData);
        showToast('Profile updated!');
      }
    } catch (err) {
      showToast(err.response?.data?.detail || 'Failed to save profile', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
    </div>
  );

  const isDisabled = status === 'pending_verification';

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="page-title">Company Profile</h1>
        <p className="page-subtitle">Set up your company details to start posting jobs.</p>
      </div>

      {toast && (
        <div className={`flex items-center gap-3 p-4 rounded-xl border font-medium text-sm ${
          toast.type === 'success' ? 'bg-[#4ade8015] text-[#4ade80] border-[#4ade8030]' : 'bg-[#f8717115] text-[#f87171] border-[#f8717130]'
        }`}>
          {toast.msg}
        </div>
      )}

      {status === 'pending_verification' && (
        <div className="bg-[#fbbf2415] border border-[#fbbf2430] text-[#fbbf24] px-6 py-4 rounded-xl flex items-center gap-4 shadow-sm">
          <AlertCircle className="text-[#fbbf24] shrink-0" size={24} />
          <div>
            <h3 className="font-semibold text-lg text-white">Under Verification</h3>
            <p className="text-sm opacity-90 mt-0.5">An admin is reviewing your profile. Once approved, you can post jobs.</p>
          </div>
        </div>
      )}

      {status === 'approved' && (
        <div className="bg-[#4ade8015] border border-[#4ade8030] text-[#4ade80] px-6 py-4 rounded-xl flex items-center gap-4 shadow-sm">
          <CheckCircle2 className="text-[#4ade80] shrink-0" size={24} />
          <div>
            <h3 className="font-semibold text-lg text-white">Profile Verified ✓</h3>
            <p className="text-sm opacity-90 mt-0.5">Your company is verified. You can now post jobs.</p>
          </div>
        </div>
      )}

      {status === 'rejected' && (
        <div className="bg-[#f8717115] border border-[#f8717130] text-[#f87171] px-6 py-4 rounded-xl flex items-center gap-4 shadow-sm">
          <AlertCircle className="text-[#f87171] shrink-0" size={24} />
          <div>
            <h3 className="font-semibold text-lg text-white">Verification Rejected</h3>
            <p className="text-sm opacity-90 mt-0.5">Your profile was rejected. Please contact support or update your details.</p>
          </div>
        </div>
      )}

      <div className="card-dark hover-3d overflow-hidden">
        <div className="p-6 md:p-8">
          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="flex items-center gap-6 pb-6 border-b border-default">
              <div className="w-24 h-24 bg-black/20 border-2 border-dashed border-default rounded-xl flex items-center justify-center text-muted">
                <Building size={32} />
              </div>
              <div>
                <h3 className="font-medium text-text">Company Logo</h3>
                <p className="text-sm text-muted">Upload a square image (max 2MB)</p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="md:col-span-2">
                <label className="block text-sm font-semibold text-[#cbd5e1] mb-1.5">Company Name</label>
                <input type="text" required disabled={isDisabled}
                  className="input-dark w-full disabled:opacity-50"
                  value={formData.company_name}
                  onChange={e => setFormData({ ...formData, company_name: e.target.value })} />
              </div>
              <div>
                <label className="block text-sm font-semibold text-[#cbd5e1] mb-1.5">Company Email</label>
                <input type="email" required disabled={isDisabled}
                  className="input-dark w-full disabled:opacity-50"
                  value={formData.company_email}
                  onChange={e => setFormData({ ...formData, company_email: e.target.value })} />
              </div>
              <div>
                <label className="block text-sm font-semibold text-[#cbd5e1] mb-1.5">Company Size</label>
                <select disabled={isDisabled}
                  className="select-dark w-full disabled:opacity-50"
                  value={formData.company_size}
                  onChange={e => setFormData({ ...formData, company_size: e.target.value })}>
                  <option value="">Select size...</option>
                  <option value="1-10">1-10 Employees</option>
                  <option value="11-50">11-50 Employees</option>
                  <option value="51-200">51-200 Employees</option>
                  <option value="201-500">201-500 Employees</option>
                  <option value="500+">500+ Employees</option>
                </select>
              </div>
            </div>

            {!isDisabled && (
              <div className="flex justify-end pt-4 border-t border-default">
                <button type="submit" disabled={saving}
                  className="btn-primary w-auto">
                  {saving ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <Save size={18} />}
                  {status === 'new' ? 'Submit for Verification' : 'Update Profile'}
                </button>
              </div>
            )}
          </form>
        </div>
      </div>
    </div>
  );
};

export default CompanyProfile;
