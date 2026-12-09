


'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';

const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
);

const ALL_SIZES = Array.from(
  { length: 29 },
  (_, i) => String(2 + i * 0.5)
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

const newVariant = {
  gender: 'men',
  color: '',
  stock: 0,
  mode: 'preorder',
  preorder_delivery_days: 15
};

const selectStyle = {
  width: '100%',
  padding: 14,
  borderRadius: 10,
  background: '#202024',
  color: '#ffffff',
  border: '1px solid #555'
};

export default function Home() {
  const [session, S] = useState(null);
  const [ready, R] = useState(false);
  const [admin, A] = useState(false);
  const [items, I] = useState([]);
  const [edit, E] = useState(null);
  const [msg, M] = useState('');
  const [busy, B] = useState(false);
  const [variants, V] = useState([]);
  const [variant, SV] = useState({...newVariant});
  const [selectedSizes, SS] = useState([]);
  const [inventoryReady, IR] = useState(false);

  const vf = (k, v) =>
    SV(old => ({ ...old, [k]: v }));

  function resetVariant() {
    SV({...newVariant});
    SS([]);
  }

  function toggleSize(size) {
    SS(old =>
      variant.id
        ? [size]
        : old.includes(size)
          ? old.filter(s => s !== size)
          : [...old, size]
    );
  }

  async function loadVariants(productId) {
    IR(false);
    V([]);

    if (!productId) return false;

    const { data, error } = await db
      .from('product_variants')
      .select('*')
      .eq('product_id', productId);

    if (error) {
      M(error.message);
      return false;
    }

    V((data || []).sort((a, b) =>
      a.gender.localeCompare(b.gender) ||
      a.color.localeCompare(b.color) ||
      Number(a.size_label) - Number(b.size_label)
    ));

    IR(true);
    return true;
  }

  async function saveSizes() {
    if (!admin || busy || !edit?.id ||
        !inventoryReady) return;

    if (!selectedSizes.length) {
      M('Select at least one size.');
      return;
    }

    const color = variant.color.trim();

    if (!color) {
      M('Enter a product color.');
      return;
    }

    const stock = variant.mode === 'preorder'
      ? 0 : Number(variant.stock);

    const days = Number(
      variant.preorder_delivery_days
    );

    if (
      (variant.mode !== 'preorder' &&
       String(variant.stock).trim() === '') ||
      !Number.isInteger(stock) ||
      stock < 0 ||
      !Number.isInteger(days) ||
      days < 1
    ) {
      M('Invalid stock or delivery days.');
      return;
    }

    const payloads = selectedSizes.map(size => ({
      product_id: edit.id,
      gender: variant.gender,
      size_label: size,
      color,
      stock,
      allow_preorder: variant.mode !== 'stock',
      preorder_delivery_days: days
    }));

    B(true);
    M('Saving sizes...');

    try {
      const exists = p => variants.some(v =>
        v.id !== variant.id &&
        v.gender === p.gender &&
        v.size_label === p.size_label &&
        v.color.trim().toLowerCase() ===
          p.color.toLowerCase()
      );

      let message;

      if (variant.id) {
        if (payloads.length !== 1) {
          throw new Error('Select one size to edit.');
        }

        if (exists(payloads[0])) {
          throw new Error('This variant already exists.');
        }

        const { error } = await db
          .from('product_variants')
          .update(payloads[0])
          .eq('id', variant.id)
          .eq('product_id', edit.id)
          .select('id')
          .single();

        if (error) throw error;

        message = 'Variant updated.';
      } else {
        const fresh = payloads.filter(p => !exists(p));
        const skipped = payloads.length - fresh.length;

        if (!fresh.length) {
          M('All selected sizes already exist. Use Edit.');
          return;
        }

        const { data, error } = await db
          .from('product_variants')
          .upsert(fresh, {
            onConflict:
              'product_id,gender,size_label,color',
            ignoreDuplicates: true
          })
          .select('id');

        if (error) throw error;

        const saved = data?.length || 0;
        message =
          `${saved} size(s) saved. ` +
          `${skipped + fresh.length - saved} existing size(s) skipped.`;
      }

      resetVariant();

      if (await loadVariants(edit.id)) {
        M(message);
      }
    } catch (error) {
      M(error.message);
    } finally {
      B(false);
    }
  }

  function editVariant(v) {
    SV({
      ...v,
      mode: v.allow_preorder
        ? v.stock > 0 ? 'both' : 'preorder'
        : 'stock'
    });

    SS([v.size_label]);

    document.getElementById('inventory-editor')
      ?.scrollIntoView({ behavior: 'smooth' });
  }

  async function deleteVariant(id) {
    if (!admin || busy || !edit?.id) return;

    if (!window.confirm('Delete this size and color?')) {
      return;
    }

    B(true);

    try {
      const { error } = await db
        .from('product_variants')
        .delete()
        .eq('id', id)
        .eq('product_id', edit.id)
        .select('id')
        .single();

      if (error) throw error;

      resetVariant();

      if (await loadVariants(edit.id)) {
        M('Variant deleted.');
      }
    } catch (error) {
      M(error.message);
    } finally {
      B(false);
    }
  }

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
          V([]);
          IR(false);
          resetVariant();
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

    if (!admin || busy || !edit) return;

    if (selectedSizes.length &&
        !window.confirm(
          'Selected sizes are not saved. Save product only?'
        )) {
      return;
    }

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

      const { data, error } = await (
        id
          ? db.from('products')
              .update(payload)
              .eq('id', id)
              .select('*')
              .single()
          : db.from('products')
              .insert(payload)
              .select('*')
              .single()
      );

      if (error) throw error;

      resetVariant();
      E(data);

      const loaded = await load();
      const inventoryLoaded = await loadVariants(data.id);

      if (loaded && inventoryLoaded) {
        M('Product saved.');
      }
    } catch (error) {
      M(error.message);
    } finally {
      B(false);
    }
  }

  async function openEditor(product) {
    B(true);
    M('');
    resetVariant();

    E({
      ...product,
      image_urls: [...(product.image_urls || [])]
    });

    try {
      await loadVariants(product.id);
    } catch (error) {
      M(error.message);
    } finally {
      B(false);
    }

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

                  {msg && <p role="status">{msg}</p>}

                  <fieldset disabled={busy}
                    style={{
                      border: 0,
                      padding: 0,
                      margin: 0,
                      minWidth: 0
                    }}>

                    <label>
                      Product Name
                      <input required value={edit.name}
                        onChange={e => field(
                          'name', e.target.value
                        )} />
                    </label>

                    <label>
                      Brand
                      <input value={edit.brand || ''}
                        onChange={e => field(
                          'brand', e.target.value
                        )} />
                    </label>

                    <label>
                      Price (USD)
                      <input type="number" min="0"
                        step="0.01" required
                        value={edit.price_cents / 100}
                        onChange={e => field(
                          'price_cents',
                          Math.round(Number(e.target.value) * 100)
                        )} />
                    </label>

                    <label>
                      <input type="checkbox"
                        checked={edit.shipping_included}
                        onChange={e => field(
                          'shipping_included', e.target.checked
                        )} />
                      Shipping included
                    </label>

                    {!edit.shipping_included && (
                      <label>
                        Shipping Cost (USD)
                        <input type="number" min="0"
                          step="0.01" required
                          value={edit.shipping_cost_cents / 100}
                          onChange={e => field(
                            'shipping_cost_cents',
                            Math.round(Number(e.target.value) * 100)
                          )} />
                      </label>
                    )}

                    <hr />

                    <section id="inventory-editor">
                      <h2>Sizes, Colors & Inventory</h2>

                      {!edit.id ? (
                        <p>Save Product first to add sizes.</p>
                      ) : !inventoryReady ? (
                        <button type="button"
                          onClick={async () => {
                            B(true);
                            try {
                              await loadVariants(edit.id);
                            } finally {
                              B(false);
                            }
                          }}>
                          Reload Inventory
                        </button>
                      ) : (
                        <>
                          <label>
                            Size Category

                            <select
                              style={selectStyle}
                              value={variant.gender}
                              onChange={e => {
                                vf('gender', e.target.value);
                                if (!variant.id) SS([]);
                              }}>
                              <option value="men">Men</option>
                              <option value="women">Women</option>
                              <option value="unisex">Unisex</option>
                            </select>
                          </label>

                          <label>
                            Product Color
                            <input
                              placeholder="White / Blue"
                              value={variant.color}
                              onChange={e => vf(
                                'color', e.target.value
                              )}
                            />
                          </label>

                          <label>
                            Product Availability

                            <select
                              style={selectStyle}
                              value={variant.mode}
                              onChange={e => {
                                const mode = e.target.value;
                                SV(old => ({
                                  ...old,
                                  mode,
                                  stock: mode === 'preorder'
                                    ? 0 : old.stock
                                }));
                              }}>
                              <option value="stock">
                                In Stock
                              </option>
                              <option value="preorder">
                                Pre-order
                              </option>
                              <option value="both">
                                Both - Stock & Pre-order
                              </option>
                            </select>
                          </label>

                          <h3>Select Sizes (US)</h3>

                          <p>
                            {selectedSizes.length} size(s) selected
                          </p>

                          {!variant.id && (
                            <div style={{
                              display: 'flex',
                              gap: 10,
                              marginBottom: 15
                            }}>
                              <button type="button"
                                onClick={() => SS([...ALL_SIZES])}>
                                Select All
                              </button>

                              <button type="button"
                                onClick={() => SS([])}>
                                Clear All
                              </button>
                            </div>
                          )}

                          <div style={{
                            display: 'grid',
                            gridTemplateColumns:
                              'repeat(auto-fit, minmax(48px, 1fr))',
                            gap: 8,
                            marginBottom: 20
                          }}>
                            {[...new Set([
                              ...ALL_SIZES,
                              ...selectedSizes
                            ])].map(size => (
                              <button
                                key={size}
                                type="button"
                                aria-pressed={
                                  selectedSizes.includes(size)
                                }
                                onClick={() => toggleSize(size)}
                                style={{
                                  background:
                                    selectedSizes.includes(size)
                                      ? '#d90429'
                                      : '#252529',
                                  color: '#ffffff',
                                  border:
                                    selectedSizes.includes(size)
                                      ? '2px solid #ff526d'
                                      : '1px solid #555',
                                  borderRadius: 9,
                                  minHeight: 48,
                                  width: '100%',
                                  padding: 6,
                                  fontSize: 15,
                                  fontWeight: 700
                                }}>
                                {size}
                              </button>
                            ))}
                          </div>

                          {variant.mode !== 'preorder' && (
                            <label>
                              Stock Quantity Per Size

                              <input
                                type="number"
                                min="0"
                                step="1"
                                value={variant.stock}
                                onChange={e => vf(
                                  'stock', e.target.value
                                )}
                              />
                            </label>
                          )}

                          {variant.mode !== 'stock' && (
                            <label>
                              Estimated Delivery (Days)

                              <input
                                type="number"
                                min="1"
                                step="1"
                                value={variant.preorder_delivery_days}
                                onChange={e => vf(
                                  'preorder_delivery_days',
                                  e.target.value
                                )}
                              />
                            </label>
                          )}

                          <button
                            type="button"
                            disabled={busy || !selectedSizes.length}
                            onClick={saveSizes}
                            style={{
                              width: '100%',
                              padding: 16,
                              background: '#d90429',
                              color: '#ffffff',
                              borderRadius: 10
                            }}>
                            {variant.id
                              ? 'Update Variant'
                              : `Save ${selectedSizes.length} Selected Sizes`}
                          </button>

                          {variant.id && (
                            <button type="button"
                              onClick={resetVariant}>
                              Cancel Edit
                            </button>
                          )}

                          <p>
                            Existing sizes are skipped to protect
                            saved stock. Use Edit to change them.
                          </p>

                          {msg && <p role="status">{msg}</p>}

                          <h3>
                            Available Variants ({variants.length})
                          </h3>

                          {['men', 'women', 'unisex'].map(g => {
                            const group = variants.filter(
                              v => v.gender === g
                            );

                            if (!group.length) return null;

                            return (
                              <div key={g}>
                                <h3 style={{
                                  textTransform: 'capitalize'
                                }}>
                                  {g} ({group.length})
                                </h3>

                                {group.map(v => (
                                  <div key={v.id} style={{
                                    border: '1px solid #555',
                                    borderRadius: 12,
                                    padding: 12,
                                    marginBottom: 12
                                  }}>
                                    <strong>
                                      US {v.size_label} — {v.color}
                                    </strong>

                                    <p>Stock: {v.stock}</p>

                                    <p style={{
                                      color: v.stock > 0
                                        ? '#22c55e'
                                        : v.allow_preorder
                                          ? '#f59e0b'
                                          : '#ef4444'
                                    }}>
                                      {v.stock > 0
                                        ? 'In Stock'
                                        : v.allow_preorder
                                          ? 'Available to Order'
                                          : 'Sold Out'}
                                    </p>

                                    {v.allow_preorder && (
                                      <p>
                                        Pre-order: {
                                          v.preorder_delivery_days
                                        } days
                                      </p>
                                    )}

                                    <button type="button"
                                      onClick={() => editVariant(v)}>
                                      Edit
                                    </button>

                                    {' '}

                                    <button type="button"
                                      onClick={() => deleteVariant(v.id)}>
                                      Delete
                                    </button>
                                  </div>
                                ))}
                              </div>
                            );
                          })}
                        </>
                      )}
                    </section>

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
                              style={{
                                fontSize: 12,
                                marginBottom: 8
                              }}>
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
                          onChange={e => field(
                            'active', e.target.checked
                          )} />
                        Publish Product
                      </label>
                    </p>

                    <button disabled={busy}>
                      {busy ? 'Please wait...' : 'Save Product'}
                    </button>

                    {' '}

                    <button type="button"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm(
                          'Close editor? Unsaved changes will be lost.'
                        )) {
                          E(null);
                          resetVariant();
                          V([]);
                          IR(false);
                        }
                      }}>
                      Close
                    </button>

                    {msg && <p role="status">{msg}</p>}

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
