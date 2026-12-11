import { useState } from 'react';

export default function Account() {
  const [form, setForm] = useState({ name: '', email: '', password: '', apiKey: '' });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  return (
    <section className="account">
      <h1>Account</h1>
      <form onSubmit={(e) => e.preventDefault()}>
        <label>Name<input name="name" value={form.name} onChange={set('name')} /></label>
        <label>Email<input name="email" type="email" value={form.email} onChange={set('email')} /></label>
        <label>Password<input name="password" type="password" value={form.password} onChange={set('password')} /></label>
        <label>API key<input name="apiKey" value={form.apiKey} onChange={set('apiKey')} /></label>
        <p className="echo">Signed in as {form.name || 'guest'}</p>
        <button type="submit" className="save">Save</button>
      </form>
    </section>
  );
}
