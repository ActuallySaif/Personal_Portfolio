import { supabase } from '../supabase'

// Supabase table the contact form writes to. Its columns:
//   full_Name (first name), last_Name, email, phone_No, subject, message
// The site's public key needs an INSERT policy on this table, and NO public SELECT policy,
// so visitors can send messages but nobody can read them back.
const TABLE = 'contact_message'

/** Sends one message. Throws with a readable message if Supabase refuses it. */
export async function sendContactMessage(form) {
  const row = {
    full_Name: form.firstName.trim(),
    last_Name: form.lastName.trim() || null,
    email: form.email.trim(),
    phone_No: form.phone.trim() || null,
    subject: form.subject.trim(),
    message: form.message.trim(),
  }
  // No .select() after insert: that would need read access, which the public must not have.
  const { error } = await supabase.from(TABLE).insert(row)
  if (error) {
    console.warn('[contact]', error.message)
    throw new Error(
      error.code === '42501'
        ? "The message couldn't be saved (the contact table has no insert policy yet)."
        : "The message couldn't be sent. Please try again in a moment."
    )
  }
}
