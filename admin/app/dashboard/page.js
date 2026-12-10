
'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import Link from 'next/link';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
);

const money = n =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD'
  }).format((n || 0) / 100);

const sum = (rows, key) =>
  rows.reduce((total, row) =>
    total + Number(row[key] || 0), 0);

async function readAll(table, columns) {
  let rows = [];
  let start = 0;

  while (true) {
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .order('id', { ascending: true })
      .range(start, start + 499);

    if (error) throw error;

    rows = rows.concat(data || []);

    if (!data || data.length < 500) break;

    start += 500;
  }

  return rows;
}

export default function Dashboard() {
  const [loading, setLoading] = useState(true);
  const [authorized, setAuthorized] = useState(false);
  const [error, setError] = useState('');
  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [variants, setVariants] = useState([]);
  const [updated, setUpdated] = useState(null);
  const [period, setPeriod] = useState(7);

  async function loadDashboard() {
    setLoading(true);
    setError('');
    setAuthorized(false);

    try {
      const { data: auth, error: authError } =
        await supabase.auth.getUser();

      if (authError || !auth.user) {
        throw new Error('Please sign in first.');
      }

      const { data: admin, error: adminError } =
        await supabase
          .from('admins')
          .select('user_id')
          .eq('user_id', auth.user.id)
          .maybeSingle();

      if (adminError) throw adminError;

      if (!admin) {
        throw new Error('Administrator access required.');
      }

      const [o, p, c, v] = await Promise.all([
        readAll(
          'orders',
          'id,order_number,customer_name,total_cents,status,payment_status,created_at,paid_at,refunded_at,source'
        ),
        readAll(
          'products',
          'id,name,active,price_cents'
        ),
        readAll(
          'customers',
          'id'
        ),
        readAll(
          'product_variants',
          'id,product_id,stock,allow_preorder'
        )
      ]);

      setOrders(o.sort((a, b) =>
        new Date(b.created_at) -
        new Date(a.created_at)
      ));

      setProducts(p);
      setCustomers(c);
      setVariants(v);
      setUpdated(new Date());
      setAuthorized(true);

    } catch (e) {
      setError(e.message || 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();

    const { data: listener } =
      supabase.auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_OUT') {
          setAuthorized(false);
          setOrders([]);
          setProducts([]);
          setCustomers([]);
          setVariants([]);
          setError('Please sign in first.');
        }
      });

    return () => listener.subscription.unsubscribe();
  }, []);

  const paid = orders.filter(
    o => o.payment_status === 'paid'
  );

  const refunded = orders.filter(
    o => o.payment_status === 'refunded'
  );

  const unpaid = orders.filter(
    o =>
      o.payment_status === 'unpaid' &&
      o.status !== 'cancelled'
  );

  const pendingShipments = orders.filter(
    o => ['confirmed', 'processing'].includes(o.status)
  );

  const delivered = orders.filter(
    o => o.status === 'delivered'
  );

  const activeProducts = products.filter(
    p => p.active
  );

  const stock = sum(variants, 'stock');

  const lowStock = variants.filter(
    v => v.stock > 0 && v.stock <= 5
  ).length;

  const outOfStock = variants.filter(
    v => v.stock === 0
  ).length;

  const preorder = variants.filter(
    v => v.allow_preorder
  ).length;

  const today = new Date();

  const chart = Array.from(
    { length: period },
    (_, i) => {
      const start = new Date(today);

      start.setDate(
        today.getDate() - period + i + 1
      );

      start.setHours(0, 0, 0, 0);

      const end = new Date(start);
      end.setDate(end.getDate() + 1);

      const value = sum(
        paid.filter(o => {
          if (!o.paid_at) return false;

          const date = new Date(o.paid_at);

          return date >= start && date < end;
        }),
        'total_cents'
      );

      return {
        label: start.toLocaleDateString(
          'en-US',
          { month: 'short', day: 'numeric' }
        ),
        value
      };
    }
  );

  const chartMax = Math.max(
    ...chart.map(d => d.value),
    1
  );

  const periodTotal = sum(chart, 'value');

  const stats = [
    ['Net Paid Sales', money(sum(paid, 'total_cents')), '$'],
    ['Total Orders', orders.length, '▤'],
    ['Total Products', products.length, '▣'],
    ['Registered Customers', customers.length, '♙'],
    ['Pending Payments', money(sum(unpaid, 'total_cents')), '$'],
    ['Pending Shipments', pendingShipments.length, '➜'],
    ['Delivered Orders', delivered.length, '✓'],
    ['Refunded Total', money(sum(refunded, 'total_cents')), '↶']
  ];

  const statusColors = {
    pending: '#eab308',
    confirmed: '#60a5fa',
    processing: '#a78bfa',
    shipped: '#38bdf8',
    out_for_delivery: '#f97316',
    delivered: '#22c55e',
    cancelled: '#ef4444'
  };

  const sources = [
    'manual',
    'whatsapp',
    'instagram',
    'website',
    'ios',
    'android'
  ];

  return (
    <main className="us-dashboard">

      <style jsx>{`
        .us-dashboard {
          max-width: 1400px;
          margin: auto;
          padding: 22px 16px 45px;
          color: #f5f5f5;
          font-family: Arial, sans-serif;
        }

        .heading {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 15px;
          margin-bottom: 24px;
        }

        h1 {
          font-size: 29px;
          margin: 0 0 8px;
        }

        h2 {
          font-size: 20px;
          margin: 0 0 18px;
        }

        .muted {
          color: #a1a1aa;
          font-size: 13px;
        }

        .stats {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 12px;
        }

        .stat, .panel {
          background: #1b1b1f;
          border: 1px solid #303036;
          border-radius: 16px;
          padding: 18px;
          min-width: 0;
        }

        .stat-icon {
          color: #ff234b;
          font-size: 23px;
          font-weight: bold;
          margin-bottom: 14px;
        }

        .stat-label {
          color: #b5b5be;
          font-size: 13px;
          margin-bottom: 10px;
        }

        .stat-value {
          font-size: clamp(18px, 3vw, 28px);
          font-weight: 800;
          overflow-wrap: anywhere;
        }

        .panel {
          margin-top: 16px;
        }

        .button {
          background: #e6002d;
          color: white;
          border: 0;
          padding: 13px 18px;
          border-radius: 10px;
          font-weight: 700;
          cursor: pointer;
        }

        .button:disabled {
          opacity: 0.5;
        }

        .periods {
          display: flex;
          gap: 8px;
        }

        .period {
          background: #303036;
          color: #ccc;
          border: 0;
          border-radius: 8px;
          padding: 9px 12px;
          cursor: pointer;
        }

        .selected {
          background: #e6002d;
          color: white;
        }

        .chart {
          display: flex;
          align-items: flex-end;
          gap: 6px;
          height: 190px;
          margin-top: 22px;
          padding-bottom: 10px;
          border-bottom: 1px solid #444;
        }

        .chart-column {
          flex: 1;
          min-width: 0;
          height: 100%;
          display: flex;
          flex-direction: column;
          justify-content: flex-end;
          align-items: center;
          gap: 7px;
        }

        .bar {
          width: 80%;
          max-width: 45px;
          background: linear-gradient(
            180deg, #ff4266, #d9002b
          );
          border-radius: 6px 6px 0 0;
        }

        .chart-label {
          font-size: 10px;
          color: #aaa;
          white-space: nowrap;
        }

        .inventory-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
        }

        .inventory-item {
          background: #27272c;
          border-radius: 10px;
          padding: 15px;
        }

        .inventory-number {
          font-size: 23px;
          font-weight: 800;
          margin-top: 8px;
          overflow-wrap: anywhere;
        }

        .actions {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
        }

        .action {
          display: block;
          padding: 17px 10px;
          border-radius: 10px;
          background: #303036;
          color: white;
          text-align: center;
          text-decoration: none;
          font-weight: bold;
        }

        .order-row {
          border-bottom: 1px solid #333;
          padding: 15px 0;
        }

        .order-row:last-child {
          border-bottom: 0;
        }

        .order-top {
          display: flex;
          justify-content: space-between;
          gap: 10px;
          font-weight: bold;
        }

        .order-meta {
          color: #aaa;
          font-size: 13px;
          margin-top: 7px;
        }

        .status {
          display: inline-block;
          font-size: 11px;
          font-weight: bold;
          margin-top: 10px;
          text-transform: uppercase;
        }

        .source-row {
          display: flex;
          justify-content: space-between;
          padding: 12px 0;
          border-bottom: 1px solid #333;
          text-transform: capitalize;
        }

        .error {
          background: #39151d;
          border: 1px solid #8b2437;
          color: #ffb4c0;
          padding: 20px;
          border-radius: 12px;
          margin-bottom: 15px;
        }

        .footer {
          color: #777;
          text-align: center;
          font-size: 11px;
          letter-spacing: 2px;
          margin-top: 35px;
        }

        @media (max-width: 800px) {
          .stats {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .stat {
            padding: 15px;
          }
        }
      `}</style>

      <div className="heading">
        <div>
          <div style={{
            color: '#ff234b',
            fontSize: 11,
            fontWeight: 800,
            letterSpacing: 3,
            marginBottom: 10
          }}>
            BUSINESS OVERVIEW
          </div>

          <h1>Dashboard</h1>

          <div className="muted">
            Welcome back, Administrator
          </div>
        </div>

        <button
          className="button"
          onClick={loadDashboard}
          disabled={loading}
        >
          {loading ? 'Loading...' : 'Refresh Data'}
        </button>
      </div>

      {error && (
        <div className="error">
          {error}
          <div style={{ marginTop: 12 }}>
            <Link href="/" style={{ color: 'white' }}>
              Return to Products / Sign in
            </Link>
          </div>
        </div>
      )}

      {loading && (
        <div className="panel">
          Loading business statistics...
        </div>
      )}

      {!loading && authorized && (
        <>
          <div className="stats">
            {stats.map(([label, value, icon]) => (
              <div className="stat" key={label}>
                <div className="stat-icon">
                  {icon}
                </div>
                <div className="stat-label">
                  {label}
                </div>
                <div className="stat-value">
                  {typeof value === 'number'
                    ? value.toLocaleString('en-US')
                    : value}
                </div>
              </div>
            ))}
          </div>

          <section className="panel">
            <div className="heading">
              <div>
                <h2>Sales Performance</h2>
                <div className="muted">
                  Last {period} days
                </div>
              </div>

              <div className="periods">
                {[7, 14, 30].map(n => (
                  <button
                    key={n}
                    className={
                      'period ' +
                      (period === n ? 'selected' : '')
                    }
                    onClick={() => setPeriod(n)}
                  >
                    {n}D
                  </button>
                ))}
              </div>
            </div>

            <div style={{
              fontSize: 30,
              fontWeight: 800
            }}>
              {money(periodTotal)}
            </div>

            <div className="muted">
              Currently paid sales in this period
            </div>

            <div className="chart">
              {chart.map((day, i) => (
                <div
                  className="chart-column"
                  key={i}
                  title={
                    day.label + ': ' + money(day.value)
                  }
                  aria-label={
                    day.label + ': ' + money(day.value)
                  }
                >
                  <div
                    className="bar"
                    style={{
                      height: day.value
                        ? Math.max(
                            4,
                            day.value / chartMax * 150
                          ) + 'px'
                        : '2px',
                      opacity: day.value ? 1 : 0.2
                    }}
                  />

                  <div className="chart-label">
                    {(period === 7 ||
                      i === 0 ||
                      i === period - 1 ||
                      (period === 14 && i % 3 === 0) ||
                      (period === 30 && i % 7 === 0))
                      ? day.label
                      : ''}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="panel">
            <h2>Quick Actions</h2>

            <div className="actions">
              <Link
                className="action"
                href="/orders"
              >
                Manage Orders
              </Link>

              <Link
                className="action"
                href="/"
              >
                Manage Products
              </Link>
            </div>
          </section>

          <section className="panel">
            <h2>Inventory Overview</h2>

            <div className="inventory-grid">
              {[
                ['Total Stock', stock, '#ffffff'],
                ['Active Products', activeProducts.length, '#22c55e'],
                ['Total Variants', variants.length, '#ffffff'],
                ['Low Stock Variants', lowStock, '#eab308'],
                ['Out of Stock', outOfStock, '#ff4266'],
                ['Preorder Variants', preorder, '#60a5fa']
              ].map(([label, value, color]) => (
                <div
                  className="inventory-item"
                  key={label}
                >
                  <div className="muted">
                    {label}
                  </div>

                  <div
                    className="inventory-number"
                    style={{ color }}
                  >
                    {value.toLocaleString('en-US')}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="panel">
            <h2>Order Status</h2>

            {Object.keys(statusColors).map(status => (
              <div
                className="source-row"
                key={status}
              >
                <span style={{
                  color: statusColors[status]
                }}>
                  {status.replaceAll('_', ' ')}
                </span>

                <strong>
                  {orders.filter(
                    o => o.status === status
                  ).length}
                </strong>
              </div>
            ))}
          </section>

          <section className="panel">
            <h2>Sales Channels</h2>

            {sources.map(source => {
              const channelOrders = orders.filter(
                o => o.source === source
              );

              const channelPaid = channelOrders.filter(
                o => o.payment_status === 'paid'
              );

              return (
                <div
                  className="source-row"
                  key={source}
                >
                  <div>
                    {source}
                    <div className="muted">
                      {channelOrders.length} orders
                    </div>
                  </div>

                  <strong>
                    {money(sum(
                      channelPaid,
                      'total_cents'
                    ))}
                  </strong>
                </div>
              );
            })}
          </section>

          <section className="panel">
            <div className="heading">
              <h2>Recent Orders</h2>

              <Link
                href="/orders"
                style={{
                  color: '#ff234b',
                  fontSize: 13,
                  fontWeight: 700
                }}
              >
                View All
              </Link>
            </div>

            {orders.length === 0 && (
              <div className="muted">
                No orders found.
              </div>
            )}

            {orders.slice(0, 5).map(order => (
              <div
                className="order-row"
                key={order.id}
              >
                <div className="order-top">
                  <span>
                    {order.order_number}
                  </span>

                  <span>
                    {money(order.total_cents)}
                  </span>
                </div>

                <div className="order-meta">
                  {order.customer_name || 'Customer'}
                  {' · '}
                  {order.source}
                </div>

                <div className="order-meta">
                  {new Date(
                    order.created_at
                  ).toLocaleString('en-US')}
                </div>

                <span
                  className="status"
                  style={{
                    color:
                      statusColors[order.status] ||
                      '#aaa'
                  }}
                >
                  {order.status.replaceAll('_', ' ')}
                  {' / '}
                  {order.payment_status}
                </span>
              </div>
            ))}
          </section>

          <div style={{
            marginTop: 20,
            textAlign: 'center'
          }} className="muted">
            Last updated: {
              updated
                ? updated.toLocaleString('en-US')
                : 'Never'
            }
          </div>
        </>
      )}

      <div className="footer">
        ULTRA SNEAKERS
        <div style={{ marginTop: 6 }}>
          ADMIN CONTROL CENTER
        </div>
      </div>
    </main>
  );
}
