
'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';

const money = n => new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD'
}).format((n || 0) / 100);

const statuses = [
  'pending', 'confirmed', 'processing',
  'shipped', 'out_for_delivery',
  'delivered', 'cancelled'
];

const methods = [
  'Cash', 'Zelle', 'Cash App', 'PayPal',
  'Apple Pay', 'Google Pay', 'Credit Card',
  'Debit Card', 'Bank Transfer', 'Other'
];

const blank = {
  name: '',
  phone: '',
  email: '',
  address: '',
  source: 'manual',
  shipping: '0',
  discount: '0',
  tax: '0',
  method: 'Cash',
  notes: ''
};

export default function Orders() {
  const [db] = useState(() => createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  ));

  const [orders, O] = useState([]);
  const [products, P] = useState([]);
  const [variants, V] = useState([]);
  const [lines, L] = useState([]);
  const [form, F] = useState(blank);
  const [pid, PID] = useState('');
  const [vid, VID] = useState('');
  const [qty, Q] = useState(1);
  const [type, T] = useState('stock');
  const [ready, R] = useState(false);
  const [allowed, A] = useState(false);
  const [busy, B] = useState(false);
  const [msg, M] = useState('');
  const [filter, FL] = useState('all');
  const [search, S] = useState('');
  const [show, SH] = useState(false);
  const [details, D] = useState({});

  async function fetchAll(query) {
    let rows = [];
    let offset = 0;

    while (true) {
      const result = await query()
        .range(offset, offset + 499);

      if (result.error) throw result.error;

      rows = rows.concat(result.data);

      if (result.data.length < 500) break;

      offset += 500;
    }

    return rows;
  }

  async function load() {
    const [a, b, c] = await Promise.all([
      fetchAll(() => db.from('orders')
        .select('*,order_items(*)')
        .order('created_at', { ascending: false })
        .order('id')),

      fetchAll(() => db.from('products')
        .select('id,name,price_cents,active,shipping_included,shipping_cost_cents')
        .eq('active', true)
        .order('name')
        .order('id')),

      fetchAll(() => db.from('product_variants')
        .select('*')
        .order('id'))
    ]);

    O(a);
    P(b);
    V(c);
  }

  useEffect(() => {
    (async () => {
      try {
        const { data: { user }, error } =
          await db.auth.getUser();

        if (error || !user) return;

        const a = await db.from('admins')
          .select('user_id')
          .eq('user_id', user.id)
          .maybeSingle();

        if (a.error) throw a.error;
        if (!a.data) return;

        A(true);
        await load();

      } catch (e) {
        M(e.message);
      } finally {
        R(true);
      }
    })();

    const { data: { subscription } } =
      db.auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_OUT') {
          A(false);
          O([]);
          P([]);
          V([]);
          L([]);
          F(blank);
          D({});
        }
      });

    return () => subscription.unsubscribe();
  }, []);

  const field = (k, v) =>
    F(f => ({ ...f, [k]: v }));

  const product = products.find(p => p.id === pid);
  const variant = variants.find(v => v.id === vid);

  const cents = v => Math.round(Number(v) * 100);

  const subtotal = lines.reduce(
    (s, l) => s + l.price * l.quantity, 0
  );

  const total = subtotal
    + cents(form.shipping)
    + cents(form.tax)
    - cents(form.discount);

  function add() {
    if (
      !product ||
      !variant ||
      variant.product_id !== pid ||
      !Number.isInteger(Number(qty)) ||
      Number(qty) < 1
    ) {
      return M('Choose a variant and valid quantity.');
    }

    const existing = lines.find(
      l => l.variant_id === vid &&
      l.fulfillment_type === type
    );

    const n = Number(qty) + (existing?.quantity || 0);

    if (type === 'stock' && n > variant.stock) {
      return M('Insufficient stock');
    }

    if (type === 'preorder' && !variant.allow_preorder) {
      return M('Pre-order unavailable');
    }

    L(old => existing
      ? old.map(l => l === existing
        ? { ...l, quantity: n }
        : l)
      : [...old, {
        variant_id: vid,
        quantity: Number(qty),
        fulfillment_type: type,
        name: product.name,
        label: `${variant.gender} / ${variant.size_label} / ${variant.color}`,
        price: product.price_cents
      }]
    );

    M('');
  }

  async function run(fn, args, after) {
    B(true);
    M('');

    try {
      const r = await db.rpc(fn, args);

      if (r.error) throw r.error;

      after?.();

      M('Saved successfully');

      try {
        await load();
      } catch (e) {
        M('Saved, but refresh failed: ' + e.message);
      }

    } catch (e) {
      M(e.message);
    } finally {
      B(false);
    }
  }

  function create(e) {
    e.preventDefault();

    if (
      !lines.length ||
      !form.name.trim() ||
      !form.address.trim() ||
      [form.shipping, form.tax, form.discount]
        .some(v => !Number.isFinite(Number(v)) || Number(v) < 0) ||
      total < 0
    ) {
      return M('Check customer, items and amounts.');
    }

    run('create_order', {
      p_customer_name: form.name,
      p_customer_phone: form.phone,
      p_customer_email: form.email,
      p_shipping_address: {
        address: form.address
      },
      p_source: form.source,
      p_items: lines.map(({
        variant_id,
        quantity,
        fulfillment_type
      }) => ({
        variant_id,
        quantity,
        fulfillment_type
      })),
      p_shipping_cents: cents(form.shipping),
      p_discount_cents: cents(form.discount),
      p_tax_cents: cents(form.tax),
      p_payment_method: form.method,
      p_notes: form.notes
    }, () => {
      F(blank);
      L([]);
      PID('');
      VID('');
      Q(1);
      SH(false);
    });
  }

  const edit = (id, k, v) =>
    D(d => ({
      ...d,
      [id]: { ...d[id], [k]: v }
    }));

  const visible = orders.filter(o =>
    (filter === 'all' || o.status === filter) &&
    [
      o.order_number,
      o.customer_name,
      o.customer_phone,
      o.customer_email
    ].some(v =>
      String(v || '').toLowerCase()
        .includes(search.toLowerCase())
    )
  );

  return (
    <main className="us-orders">

      <style>{`
        .us-orders {
          background: #111114;
          color: #f5f5f5;
          min-height: 100vh;
          padding: 24px;
          font-family: Arial, sans-serif;
          box-sizing: border-box;
        }

        .us-orders * {
          box-sizing: border-box;
        }

        .us-orders a {
          color: #fff;
        }

        .us-orders h1 {
          font-size: 26px;
        }

        .us-orders h2 {
          font-size: 19px;
        }

        .us-orders .red {
          color: #ef2348;
        }

        .us-orders .panel {
          background: #202024;
          border: 1px solid #36363b;
          border-radius: 14px;
          padding: 16px;
          margin: 14px 0;
        }

        .us-orders .grid {
          display: grid;
          grid-template-columns:
            repeat(auto-fit, minmax(145px, 1fr));
          gap: 10px;
        }

        .us-orders .stat {
          background: #202024;
          padding: 16px;
          border-radius: 12px;
        }

        .us-orders .stat strong {
          display: block;
          font-size: 24px;
          margin-top: 8px;
        }

        .us-orders label {
          display: block;
          font-size: 13px;
          color: #bbb;
          margin: 8px 0;
        }

        .us-orders input,
        .us-orders select,
        .us-orders textarea {
          display: block;
          width: 100%;
          padding: 11px;
          margin-top: 5px;
          background: #111114;
          color: #fff;
          border: 1px solid #555;
          border-radius: 8px;
          font-size: 16px;
        }

        .us-orders button {
          background: #d90429;
          color: white;
          border: 0;
          border-radius: 8px;
          padding: 12px 15px;
          font-weight: bold;
          cursor: pointer;
          margin: 5px 5px 5px 0;
        }

        .us-orders button:disabled {
          opacity: .45;
          cursor: not-allowed;
        }

        .us-orders .secondary {
          background: #414149;
        }

        .us-orders .muted {
          color: #b5b5bc;
          font-size: 13px;
        }

        .us-orders .row {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          align-items: center;
          justify-content: space-between;
        }

        .us-orders .message {
          padding: 12px;
          background: #303038;
          border-radius: 8px;
          overflow-wrap: anywhere;
        }

        .us-orders details summary {
          cursor: pointer;
          padding: 8px 0;
        }

        .us-orders pre {
          white-space: pre-wrap;
          overflow-wrap: anywhere;
        }

        @media(max-width:600px) {
          .us-orders {
            padding: 14px;
          }
        }
      `}</style>

      <a href="/">← Products</a>

      <h1>
        ULTRA <span className="red">SNEAKERS</span>
      </h1>

      <h2>Orders Dashboard</h2>

      {msg && (
        <p role="status" className="message">
          {msg}
        </p>
      )}

      {!ready ? (
        <p>Loading...</p>
      ) : !allowed ? (
        <p>
          Administrator access required.
          {' '}<a href="/">Sign in</a>
        </p>
      ) : (
        <>

          <div className="grid">

            {[
              ['Total Orders', orders.length],

              ['Pending', orders.filter(
                o => o.status === 'pending'
              ).length],

              ['Processing', orders.filter(
                o => ['confirmed', 'processing']
                  .includes(o.status)
              ).length],

              ['Shipped', orders.filter(
                o => ['shipped', 'out_for_delivery']
                  .includes(o.status)
              ).length],

              ['Delivered', orders.filter(
                o => o.status === 'delivered'
              ).length],

              ['Cancelled', orders.filter(
                o => o.status === 'cancelled'
              ).length],

              ['Paid Order Total', money(
                orders.filter(
                  o => o.payment_status === 'paid'
                ).reduce(
                  (s, o) => s + o.total_cents, 0
                )
              )],

              ['Refunded Total', money(
                orders.filter(
                  o => o.payment_status === 'refunded'
                ).reduce(
                  (s, o) => s + o.total_cents, 0
                )
              )]

            ].map(([k, v]) => (
              <div className="stat" key={k}>
                {k}
                <strong>{v}</strong>
              </div>
            ))}

          </div>

          <button
            disabled={busy}
            onClick={() => SH(!show)}
          >
            {show ? 'Close Form' : '+ Create New Order'}
          </button>

          <button
            className="secondary"
            disabled={busy}
            onClick={() => load().catch(
              e => M(e.message)
            )}
          >
            Refresh
          </button>

          {show && (
            <form className="panel" onSubmit={create}>

              <h2>New Order</h2>

              {!products.length && (
                <p>
                  No active products.
                  Activate a product in Products first.
                </p>
              )}

              <div className="grid">

                {[
                  ['name', 'Customer Name'],
                  ['phone', 'Phone'],
                  ['email', 'Email']
                ].map(([k, label]) => (
                  <label key={k}>
                    {label}

                    <input
                      required={k === 'name'}
                      type={k === 'email' ? 'email' : 'text'}
                      value={form[k]}
                      onChange={e =>
                        field(k, e.target.value)
                      }
                    />

                  </label>
                ))}

              </div>

              <label>
                Shipping Address

                <textarea
                  required
                  value={form.address}
                  onChange={e =>
                    field('address', e.target.value)
                  }
                />

              </label>

              <label>
                Order Source

                <select
                  value={form.source}
                  onChange={e =>
                    field('source', e.target.value)
                  }
                >

                  {[
                    'manual',
                    'whatsapp',
                    'instagram',
                    'website',
                    'ios',
                    'android'
                  ].map(x => (
                    <option key={x}>{x}</option>
                  ))}

                </select>

              </label>

              <div className="grid">

                <label>
                  Product

                  <select
                    value={pid}
                    onChange={e => {
                      PID(e.target.value);
                      VID('');
                    }}
                  >

                    <option value="">
                      Choose Product
                    </option>

                    {products.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name} — {money(p.price_cents)}
                      </option>
                    ))}

                  </select>

                </label>

                <label>
                  Variant

                  <select
                    value={vid}
                    onChange={e => VID(e.target.value)}
                  >

                    <option value="">
                      Choose Variant
                    </option>

                    {variants.filter(
                      v => v.product_id === pid
                    ).map(v => (
                      <option key={v.id} value={v.id}>

                        {v.gender} / {v.size_label} /
                        {' '}{v.color} —
                        {' '}{v.stock} available

                        {v.allow_preorder
                          ? ' + preorder'
                          : ''}

                      </option>
                    ))}

                  </select>

                </label>

                <label>
                  Quantity

                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={qty}
                    onChange={e => Q(e.target.value)}
                  />

                </label>

                <label>
                  Fulfillment

                  <select
                    value={type}
                    onChange={e => T(e.target.value)}
                  >
                    <option value="stock">Stock</option>
                    <option value="preorder">
                      Pre-order
                    </option>
                  </select>

                </label>

              </div>

              <button
                type="button"
                disabled={busy}
                onClick={add}
              >
                + Add Item
              </button>

              {lines.map((l, i) => (
                <div className="row" key={i}>

                  <span>
                    {l.name} · {l.label} ·
                    {' '}{l.fulfillment_type} ×
                    {' '}{l.quantity} —
                    {' '}{money(l.price * l.quantity)}
                  </span>

                  <button
                    type="button"
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      L(old => old.filter(
                        (_, j) => j !== i
                      ))
                    }
                  >
                    Remove
                  </button>

                </div>
              ))}

              <p>Subtotal: {money(subtotal)}</p>

              <div className="grid">

                {[
                  'shipping',
                  'discount',
                  'tax'
                ].map(k => (
                  <label key={k}>

                    {k} ($)

                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      value={form[k]}
                      onChange={e =>
                        field(k, e.target.value)
                      }
                    />

                  </label>
                ))}

              </div>

              <label>
                Payment Method

                <select
                  value={form.method}
                  onChange={e =>
                    field('method', e.target.value)
                  }
                >

                  {methods.map(x => (
                    <option key={x}>{x}</option>
                  ))}

                </select>

              </label>

              <label>
                Notes

                <textarea
                  value={form.notes}
                  onChange={e =>
                    field('notes', e.target.value)
                  }
                />

              </label>

              <h2>Total: {money(total)}</h2>

              <button disabled={busy || !lines.length}>
                {busy ? 'Saving...' : 'Create Order'}
              </button>

            </form>
          )}

          <div className="grid">

            <label>
              Search Orders

              <input
                value={search}
                onChange={e => S(e.target.value)}
                placeholder="Order or customer"
              />

            </label>

            <label>
              Status

              <select
                value={filter}
                onChange={e => FL(e.target.value)}
              >

                {['all', ...statuses].map(x => (
                  <option key={x}>{x}</option>
                ))}

              </select>

            </label>

          </div>

          {!visible.length && (
            <div className="panel">
              <h2>No Orders Found</h2>
              <p>Your orders will appear here.</p>
            </div>
          )}

          {visible.map(o => {

            const d = details[o.id] || {};

            const next = {
              confirmed: 'processing',
              processing: 'shipped',
              shipped: 'out_for_delivery',
              out_for_delivery: 'delivered'
            }[o.status];

            return (

              <section className="panel" key={o.id}>

                <div className="row">
                  <strong>{o.order_number}</strong>
                  <strong>{money(o.total_cents)}</strong>
                </div>

                <p>{o.customer_name} · {o.source}</p>

                <p className="muted">
                  {o.status.toUpperCase()} /
                  {' '}{o.payment_status.toUpperCase()}
                  {' '}·
                  {' '}{new Date(o.created_at)
                    .toLocaleString()}
                </p>

                <details>

                  <summary>Order Details</summary>

                  <p>
                    {o.customer_phone}
                    {' '}{o.customer_email}
                  </p>

                  <pre>
                    {JSON.stringify(
                      o.shipping_address, null, 2
                    )}
                  </pre>

                  {o.order_items?.map(i => (
                    <p key={i.id}>

                      {i.product_name} ·
                      {' '}{i.gender} /
                      {' '}{i.size_label} /
                      {' '}{i.color} ×
                      {' '}{i.quantity} ·
                      {' '}{i.fulfillment_type}

                      {i.preorder_delivery_days
                        ? ` (${i.preorder_delivery_days} days)`
                        : ''}

                    </p>
                  ))}

                  <p>{o.notes}</p>

                  <p>
                    Tracking: {o.shipping_carrier}
                    {' '}{o.tracking_number}
                  </p>

                  {o.estimated_delivery_at && (
                    <p>
                      Estimated Delivery:
                      {' '}{new Date(
                        o.estimated_delivery_at
                      ).toLocaleDateString()}
                    </p>
                  )}

                </details>

                {o.status === 'pending' && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      run('confirm_order', {
                        p_order_id: o.id
                      })
                    }
                  >
                    Confirm Order
                  </button>
                )}

                {[
                  'pending',
                  'confirmed',
                  'processing'
                ].includes(o.status) && (
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(
                        'Cancel this order?'
                      )) {
                        run('cancel_order', {
                          p_order_id: o.id
                        });
                      }
                    }}
                  >
                    Cancel Order
                  </button>
                )}

                {next && (
                  <>

                    {next === 'shipped' && (
                      <div className="grid">

                        <label>
                          Shipping Carrier

                          <input
                            placeholder="UPS, USPS, FedEx..."
                            value={
                              d.carrier ??
                              o.shipping_carrier ??
                              ''
                            }
                            onChange={e =>
                              edit(
                                o.id,
                                'carrier',
                                e.target.value
                              )
                            }
                          />

                        </label>

                        <label>
                          Tracking Number

                          <input
                            value={
                              d.tracking ??
                              o.tracking_number ??
                              ''
                            }
                            onChange={e =>
                              edit(
                                o.id,
                                'tracking',
                                e.target.value
                              )
                            }
                          />

                        </label>

                        <label>
                          Estimated Delivery

                          <input
                            type="date"
                            value={d.date || ''}
                            onChange={e =>
                              edit(
                                o.id,
                                'date',
                                e.target.value
                              )
                            }
                          />

                        </label>

                      </div>
                    )}

                    <button
                      disabled={busy}
                      onClick={() =>
                        run('update_order_status', {
                          p_order_id: o.id,
                          p_status: next,
                          p_tracking_number:
                            d.tracking ?? null,
                          p_shipping_carrier:
                            d.carrier ?? null,
                          p_estimated_delivery_at:
                            d.date
                              ? new Date(
                                d.date + 'T12:00:00'
                              ).toISOString()
                              : null
                        })
                      }
                    >
                      Mark {next.replaceAll('_', ' ')}
                    </button>

                  </>
                )}

                {o.payment_status === 'unpaid' &&
                  o.status !== 'cancelled' && (
                    <>

                      <label>
                        Payment Method

                        <select
                          value={
                            d.method ??
                            o.payment_method ??
                            'Cash'
                          }
                          onChange={e =>
                            edit(
                              o.id,
                              'method',
                              e.target.value
                            )
                          }
                        >

                          {[...new Set([
                            o.payment_method,
                            ...methods
                          ].filter(Boolean))].map(x => (
                            <option key={x}>{x}</option>
                          ))}

                        </select>

                      </label>

                      <label>
                        Payment Reference

                        <input
                          value={d.reference || ''}
                          onChange={e =>
                            edit(
                              o.id,
                              'reference',
                              e.target.value
                            )
                          }
                        />

                      </label>

                      <button
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm(
                            'Confirm money has been received?'
                          )) {
                            run('update_order_payment', {
                              p_order_id: o.id,
                              p_payment_status: 'paid',
                              p_payment_method:
                                d.method ??
                                o.payment_method ??
                                'Cash',
                              p_payment_reference:
                                d.reference ?? null
                            });
                          }
                        }}
                      >
                        Mark as Paid
                      </button>

                    </>
                  )}

                {o.payment_status === 'paid' && (
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(
                        'Confirm the full refund has already been issued externally?'
                      )) {
                        run('update_order_payment', {
                          p_order_id: o.id,
                          p_payment_status: 'refunded'
                        });
                      }
                    }}
                  >
                    Mark as Refunded
                  </button>
                )}

              </section>

            );
          })}

        </>
      )}

    </main>
  );
}
