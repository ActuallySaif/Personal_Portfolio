import React, { useEffect, useRef, useState } from 'react';
import './ContactPanel.css';
import { sendContactMessage } from '../../data/contact';

const EMPTY = { firstName: '', lastName: '', email: '', phone: '', subject: '', message: '', company: '' };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^[+()\d\s-]{6,20}$/;
const MAX_MESSAGE = 2000;

function validate(f) {
  const e = {};
  if (!f.firstName.trim()) e.firstName = 'Required';
  if (!f.email.trim()) e.email = 'Required';
  else if (!EMAIL.test(f.email.trim())) e.email = "That doesn't look like an email";
  if (f.phone.trim() && !PHONE.test(f.phone.trim())) e.phone = 'Digits, spaces, + ( ) - only';
  if (!f.subject.trim()) e.subject = 'Required';
  if (f.message.trim().length < 10) e.message = 'At least a sentence, please';
  return e;
}

/**
 * Slide-in contact panel (HUD style) that writes to Supabase `contact_message`.
 * open / onClose are controlled by the page (About uses the #contact hash).
 */
export default function ContactPanel({ open, onClose }) {
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [touched, setTouched] = useState(false);
  const [status, setStatus] = useState('idle'); // idle | sending | sent | error
  const [failure, setFailure] = useState('');
  const first = useRef(null);
  const panel = useRef(null);

  // Focus the first field when opening; Escape closes.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => (status === 'sent' ? panel.current : first.current)?.focus(), 350);
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose, status]);

  const set = (key) => (e) => {
    const next = { ...form, [key]: e.target.value };
    setForm(next);
    if (touched) setErrors(validate(next));
  };

  const submit = async (e) => {
    e.preventDefault();
    setTouched(true);
    const found = validate(form);
    setErrors(found);
    if (Object.keys(found).length) return;
    // Spam trap: real people never see or fill the hidden "company" field.
    if (form.company) {
      setStatus('sent');
      return;
    }
    setStatus('sending');
    try {
      await sendContactMessage(form);
      setStatus('sent');
      setForm(EMPTY);
      setTouched(false);
    } catch (err) {
      setFailure(err.message);
      setStatus('error');
    }
  };

  const field = (key, label, props = {}, wide = false) => (
    <label className={`contact-field${wide ? ' contact-field--wide' : ''}${errors[key] ? ' has-error' : ''}`}>
      <span className="contact-label">
        {label}
        {props.required && <em aria-hidden="true">*</em>}
        {errors[key] && <span className="contact-error">{errors[key]}</span>}
      </span>
      {props.as === 'textarea' ? (
        <textarea
          value={form[key]}
          onChange={set(key)}
          rows={6}
          maxLength={MAX_MESSAGE}
          aria-invalid={Boolean(errors[key])}
          required={props.required}
        />
      ) : (
        <input
          ref={props.inputRef}
          type={props.type || 'text'}
          value={form[key]}
          onChange={set(key)}
          autoComplete={props.autoComplete}
          aria-invalid={Boolean(errors[key])}
          required={props.required}
        />
      )}
    </label>
  );

  return (
    <>
      <div className={`contact-scrim${open ? ' is-open' : ''}`} onClick={onClose} aria-hidden="true" />
      <aside
        ref={panel}
        tabIndex={-1}
        className={`contact-panel${open ? ' is-open' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="contact-title"
        aria-hidden={!open}
        inert={!open}
      >
        <header className="contact-head">
          <p className="contact-kicker">Transmission // 06</p>
          <h2 id="contact-title" className="contact-title">Get in touch</h2>
          <button type="button" className="contact-close" onClick={onClose} aria-label="Close contact form">
            ✕
          </button>
        </header>

        {status === 'sent' ? (
          <div className="contact-sent">
            <p className="contact-kicker">Status // received</p>
            <p className="contact-sent-title">Message received.</p>
            <p className="contact-sent-text">Thanks for reaching out. I'll get back to you soon.</p>
            <div className="contact-actions">
              <button type="button" className="contact-secondary" onClick={() => setStatus('idle')}>
                Send another
              </button>
              <button type="button" className="contact-submit" onClick={onClose}>
                Close
              </button>
            </div>
          </div>
        ) : (
          <form className="contact-form" onSubmit={submit} noValidate>
            {field('firstName', 'First name', { required: true, autoComplete: 'given-name', inputRef: first })}
            {field('lastName', 'Last name', { autoComplete: 'family-name' })}
            {field('email', 'Email', { required: true, type: 'email', autoComplete: 'email' })}
            {field('phone', 'Phone', { type: 'tel', autoComplete: 'tel' })}
            {field('subject', 'Subject', { required: true }, true)}
            {field('message', 'Message', { required: true, as: 'textarea' }, true)}

            {/* Spam trap, hidden from people */}
            <label className="contact-trap" aria-hidden="true">
              Company
              <input tabIndex={-1} autoComplete="off" value={form.company} onChange={set('company')} />
            </label>

            {status === 'error' && <p className="contact-failure" role="alert">{failure}</p>}

            <div className="contact-actions contact-field--wide">
              <span className="contact-count">
                {form.message.length}/{MAX_MESSAGE}
              </span>
              <button type="submit" className="contact-submit" disabled={status === 'sending'}>
                {status === 'sending' ? 'Transmitting…' : 'Send message →'}
              </button>
            </div>
          </form>
        )}
      </aside>
    </>
  );
}
