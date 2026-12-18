import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { CreateProspectInput } from '../types';

interface AddProspectModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (input: CreateProspectInput) => Promise<void>;
}

const EMPTY_FORM: CreateProspectInput = {
  name: '',
  email: '',
  company: '',
  role: '',
  website: '',
  notes: '',
};

export function AddProspectModal({
  open,
  onClose,
  onSubmit,
}: AddProspectModalProps) {
  const [form, setForm] = useState<CreateProspectInput>(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, submitting, onClose]);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !form.email.trim() || !form.company.trim()) {
      setError('Name, Email, and Company are required.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        name: form.name.trim(),
        email: form.email.trim(),
        company: form.company.trim(),
        role: form.role.trim(),
        website: form.website.trim(),
        notes: form.notes.trim(),
      });
      setForm(EMPTY_FORM);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to create prospect.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-prospect-title"
      onClick={() => !submitting && onClose()}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 id="add-prospect-title" className="modal-title">
              Add New Prospect
            </h2>
            <p className="modal-subtitle">
              Enter lead details to start the research &amp; outreach pipeline.
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close modal"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-form">
          {error && <div className="alert alert-error">{error}</div>}

          <div className="form-grid">
            <label className="field">
              <span className="field-label">
                Full Name <span className="required">*</span>
              </span>
              <input
                id="prospect-name"
                name="name"
                type="text"
                className="input"
                placeholder="e.g. Maya Lin"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
                autoFocus
              />
            </label>

            <label className="field">
              <span className="field-label">
                Work Email <span className="required">*</span>
              </span>
              <input
                id="prospect-email"
                name="email"
                type="email"
                className="input"
                placeholder="maya@acme.io"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                required
              />
            </label>

            <label className="field">
              <span className="field-label">
                Company <span className="required">*</span>
              </span>
              <input
                id="prospect-company"
                name="company"
                type="text"
                className="input"
                placeholder="Acme Cloud"
                value={form.company}
                onChange={(e) => setForm({ ...form, company: e.target.value })}
                required
              />
            </label>

            <label className="field">
              <span className="field-label">Role / Title</span>
              <input
                id="prospect-role"
                name="role"
                type="text"
                className="input"
                placeholder="VP of Revenue Operations"
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
              />
            </label>
          </div>

          <label className="field">
            <span className="field-label">Company Website</span>
            <input
              id="prospect-website"
              name="website"
              type="text"
              className="input"
              placeholder="https://acme.io"
              value={form.website}
              onChange={(e) => setForm({ ...form, website: e.target.value })}
            />
          </label>

          <label className="field">
            <span className="field-label">Context &amp; Notes</span>
            <textarea
              id="prospect-notes"
              name="notes"
              className="textarea"
              rows={3}
              placeholder="Recent Series B announcement, hiring SDRs, or inbound referral context..."
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </label>

          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
            >
              {submitting ? 'Adding Prospect...' : 'Add Prospect'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
