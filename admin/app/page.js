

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
  active: false,
  image_urls: []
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
        if (!s) {
          A(false);
          I([]);
          E(null);
        }
      }
    );

    return () => data.subscription.unsubscribe();
  }, []);

  async function load() {
    const { data, error } = await db
      .from('products')
      .select('*')
      .order('name');

    if (error) {
      M(error.message);
      return false;
    }

    I(data || []);
    return true;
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

    try {
      const f = new FormData(e.currentTarget);

      const { error } = await db.auth.signInWithPassword({
        email: f.get('email'),
        password: f.get('password')
      });

      if (error) throw error;
    } catch (error) {
      M(error.message);
    } finally {
      B(false);
    }
  }

  const field = (k, v) =>
    E(old => ({ ...old, [k]: v }));

  async function uploadImages(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';

    if (!admin || !edit || busy || !files.length) return;

    B(true);
    M('Uploading images...');

    const allowed = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp'
    };

    let uploaded = 0;

    try {
      for (const file of files) {
        const ext = allowed[file.type];

        if (!ext) {
          throw new Error(
            'Please use JPG, PNG or WEBP images.'
          );
        }

        if (file.size > 10 * 1024 * 1024) {
          throw new Error('Maximum image size is 10 MB.');
        }

        const path =
          `${session.user.id}/${crypto.randomUUID()}.${ext}`;

        const { error } = await db.storage
          .from('product-images')
          .upload(path, file, {
            contentType: file.type,
            upsert: false
          });

        if (error) throw error;

        const { data } = db.storage
          .from('product-images')
          .getPublicUrl(path);

        E(old => ({
          ...old,
          image_urls: [
            ...(old.image_urls || []),
            data.publicUrl
          ]
        }));

        uploaded++;
      }

      M('Images uploaded. Save Product to confirm.');
    } catch (error) {
      M(`${uploaded} image(s) uploaded. ${error.message}`);
    } finally {
      B(false);
    }
  }

  function removeImage(index) {
    E(old => ({
      ...old,
      image_urls: old.image_urls.filter(
        (_, i) => i !== index
      )
    }));
  }

  function makeMain(index) {
    E(old => {
      const images = [...old.image_urls];
      const [selected] = images.splice(index, 1);
      images.unshift(selected);

      return { ...old, image_urls: images };
    });
  }

  async function save(e) {
    e.preventDefault();
    if (!admin || busy) return;

    B(true);
    M('');

    try {
      const {
        id, name, brand, price_cents,
        shipping_included, shipping_cost_cents,
        active, image_urls
      } = edit;

      const payload = {
        name,
        brand,
        price_cents,
        shipping_included,
        shipping_cost_cents: shipping_included
          ? 0 : shipping_cost_cents,
        active,
        image_urls: image_urls || [],
        updated_at: new Date().toISOString()
      };

      const { error } = await (
        id
          ? db.from('products')
              .update(payload)
              .eq('id', id)
              .select('id')
              .single()
          : db.from('products')
              .insert(payload)
              .select('id')
              .single()
      );

      if (error) throw error;

      E(null);
      const loaded = await load();

      if (loaded) M('Product saved.');
    } catch (error) {
      M(error.message);
    } finally {
      B(false);
    }
  }

  function openEditor(product) {
    M('');
    E({
      ...product,
      image_urls: [...(product.image_urls || [])]
    });

    setTimeout(() => {
      document.getElementById('product-editor')
        ?.scrollIntoView({ behavior: 'smooth' });
    }, 100);
  }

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
          <button disabled={busy}
            onClick={() => db.auth.signOut()}>
            Sign out
          </button>

          {admin && (
            <>
              <section className="card">
                <h2>Products ({items.length})</h2>

                <button disabled={busy}
                  onClick={() => openEditor(blank)}>
                  + Add Product
                </button>
              </section>

              <div className="grid">
                {items.map(p => (
                  <div className="card" key={p.id}>

                    {p.image_urls?.[0] && (
                      <img
                        src={p.image_urls[0]}
                        alt={p.name}
                        loading="lazy"
                        style={{
                          width: '100%',
                          height: 220,
                          objectFit: 'contain',
                          borderRadius: 14,
                          background: '#202024'
                        }}
                      />
                    )}

                    <h2>{p.name}</h2>
                    <p>{p.brand}</p>
                    <h2>${(p.price_cents / 100).toFixed(2)}</h2>

                    <p>
                      {p.shipping_included
                        ? 'Free shipping'
                        : 'Extra shipping'}
                    </p>

                    <p>{p.active ? 'Published' : 'Draft'}</p>
                    <p>{p.image_urls?.length || 0} photos</p>

                    <button disabled={busy}
                      onClick={() => openEditor(p)}>
                      Edit Product
                    </button>
                  </div>
                ))}
              </div>

              {edit && (
                <form id="product-editor"
                  className="card" onSubmit={save}>

                  <h2>Edit Product</h2>

                  <fieldset disabled={busy}
                    style={{ border: 0, padding: 0, margin: 0 }}>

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

                  <hr />

                  <h2>Product Images</h2>

                  <p>Add photos from your device.</p>
                  <p>JPG, PNG or WEBP — max 10 MB each.</p>

                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    onChange={uploadImages}
                  />

                  <div style={{
                    display: 'grid',
                    gridTemplateColumns:
                      'repeat(auto-fit, minmax(130px, 1fr))',
                    gap: 12,
                    marginTop: 20
                  }}>

                    {(edit.image_urls || []).map((url, index) => (
                      <div key={url + index} style={{
                        background: '#202024',
                        padding: 10,
                        borderRadius: 12
                      }}>

                        <img
                          src={url}
                          alt={`Product photo ${index + 1}`}
                          style={{
                            width: '100%',
                            height: 130,
                            objectFit: 'contain',
                            borderRadius: 8
                          }}
                        />

                        <p>
                          {index === 0
                            ? 'Main Photo'
                            : `Photo ${index + 1}`}
                        </p>

                        {index !== 0 && (
                          <button type="button"
                            onClick={() => makeMain(index)}
                            style={{ fontSize: 12, marginBottom: 8 }}>
                            Set as Main
                          </button>
                        )}

                        <button type="button"
                          onClick={() => removeImage(index)}
                          style={{ fontSize: 12 }}>
                          Remove
                        </button>

                      </div>
                    ))}
                  </div>

                  <p>
                    <label>
                      <input type="checkbox"
                        checked={edit.active}
                        onChange={e => field('active', e.target.checked)} />
                      Publish Product
                    </label>
                  </p>

                  <button disabled={busy}>
                    {busy ? 'Please wait...' : 'Save Product'}
                  </button>

                  {' '}

                  <button type="button"
                    disabled={busy}
                    onClick={() => E(null)}>
                    Cancel
                  </button>

                  </fieldset>
                </form>
              )}
            </>
          )}
        </>
      )}
    </main>
  );
}
