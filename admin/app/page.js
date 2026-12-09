'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';

const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
);

const blank = {
  name: '',
  brand: '',
  price_cents: 0,
  shipping_included: true,
  shipping_cost_cents: 0,
  active: false
};

export default function Home() {
  const [session, S] = useState(null);
  const [ready, R] = useState(false);
  const [admin, A] = useState(false);
  const [items, I] = useState([]);
  const [edit, E] = useState(null);
  const [msg, M] = useState('');
  const [busy, B] = useState(false);

  useEffect(() => {
    db.auth.getSession().then(({ data }) => {
      S(data.session);
      R(true);
    });

    const { data } = db.auth.onAuthStateChange(
      (_, s) => {
        S(s);
        A(false);
        I([]);
        E(null);
      }
    );

    return () => data.subscription.unsubscribe();
  }, []);

  async function load() {
    const { data, error } = await db
      .from('products')
      .select('*')
      .order('name');

    if (error) M(error.message);
    else I(data);
  }

  useEffect(() => {
    let live = true;

    if (session) {
      db.from('admins')
        .select('user_id')
        .eq('user_id', session.user.id)
        .maybeSingle()
        .then(({ data, error }) => {
          if (!live) return;
          A(!!data);
          if (data) load();
          else M(error?.message || 'Access denied');
        });
    }

    return () => { live = false; };
  }, [session]);

  async function login(e) {
    e.preventDefault();
    B(true);
    M('');

    const f = new FormData(e.currentTarget);

    const { error } = await db.auth.signInWithPassword({
      email: f.get('email'),
      password: f.get('password')
    });

    if (error) M(error.message);
    B(false);
  }

  async function save(e) {
    e.preventDefault();
    if (!admin) return;

    B(true);
    M('');

    const {
      id, name, brand, price_cents,
      shipping_included, shipping_cost_cents,
      active
    } = edit;

    const payload = {
      name,
      brand,
      price_cents,
      shipping_included,
      shipping_cost_cents: shipping_included
        ? 0 : shipping_cost_cents,
      active,
      updated_at: new Date().toISOString()
    };

    const { error } = await (
      id
        ? db.from('products').update(payload).eq('id', id)
        : db.from('products').insert(payload)
    );

    if (error) M(error.message);
    else {
      E(null);
      await load();
      M('Product saved.');
    }

    B(false);
  }

  const field = (k, v) =>
    E(old => ({ ...old, [k]: v }));

  return (
    <main>
      <h1>
        ULTRA <span style={{ color: '#d90429' }}>
          SNEAKERS
        </span>
      </h1>

      <h2>Management Dashboard</h2>

      {msg && <p role="status">{msg}</p>}

      {!ready ? <p>Loading...</p> : !session ? (
        <form className="card login" onSubmit={login}>
          <h2>Administrator Login</h2>

          <label>
            Email
            <input name="email" type="email" required />
          </label>

          <label>
            Password
            <input name="password" type="password" required />
          </label>

          <button disabled={busy}>Sign in</button>
        </form>
      ) : (
        <>
          <button onClick={() => db.auth.signOut()}>
            Sign out
          </button>

          {admin && (
            <>
              <section className="card">
                <h2>Products ({items.length})</h2>

                <button onClick={() => E({ ...blank })}>
                  + Add Product
                </button>
              </section>

              <div className="grid">
                {items.map(p => (
                  <div className="card" key={p.id}>
                    <h2>{p.name}</h2>
                    <p>{p.brand}</p>
                    <h2>${(p.price_cents / 100).toFixed(2)}</h2>

                    <p>
                      {p.shipping_included
                        ? 'Free shipping'
                        : 'Extra shipping'}
                    </p>

                    <p>{p.active ? 'Published' : 'Draft'}</p>

                    <button onClick={() => E({ ...p })}>
                      Edit Product
                    </button>
                  </div>
                ))}
              </div>

              {edit && (
                <form className="card" onSubmit={save}>
                  <h2>Edit Product</h2>

                  <label>
                    Product Name
                    <input required value={edit.name}
                      onChange={e => field('name', e.target.value)} />
                  </label>

                  <label>
                    Brand
                    <input value={edit.brand || ''}
                      onChange={e => field('brand', e.target.value)} />
                  </label>

                  <label>
                    Price (USD)
                    <input type="number" min="0" step="0.01"
                      required value={edit.price_cents / 100}
                      onChange={e => field('price_cents',
                        Math.round(Number(e.target.value) * 100))} />
                  </label>

                  <label>
                    <input type="checkbox"
                      checked={edit.shipping_included}
                      onChange={e => field('shipping_included',
                        e.target.checked)} />
                    Shipping included
                  </label>

                  {!edit.shipping_included && (
                    <label>
                      Shipping Cost (USD)
                      <input type="number" min="0" step="0.01"
                        required value={edit.shipping_cost_cents / 100}
                        onChange={e => field('shipping_cost_cents',
                          Math.round(Number(e.target.value) * 100))} />
                    </label>
                  )}

                  <p>
                    <label>
                      <input type="checkbox" checked={edit.active}
                        onChange={e => field('active', e.target.checked)} />
                      Publish Product
                    </label>
                  </p>

                  <button disabled={busy}>Save Product</button>
                  {' '}
                  <button type="button" onClick={() => E(null)}>
                    Cancel
                  </button>
                </form>
              )}
            </>
          )}
        </>
      )}
    </main>
  );
}
