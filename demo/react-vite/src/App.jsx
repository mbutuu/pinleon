import { useEffect, useState } from 'react';
import ProductCard from './ProductCard.jsx';
import Account from './Account.jsx';

const PRODUCTS = [
  { id: 'oats', name: 'Rolled oats', price: 3.2, unit: '1 kg', tag: 'Staple' },
  { id: 'lentils', name: 'Red lentils', price: 2.75, unit: '500 g', tag: 'Protein' },
  { id: 'olive', name: 'Extra virgin olive oil', price: 9.9, unit: '750 ml', tag: 'Pantry' },
  { id: 'rice', name: 'Basmati rice', price: 4.1, unit: '1 kg', tag: 'Staple' },
];

function usePath() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const on = () => setPath(location.pathname);
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  const go = (p) => {
    history.pushState(null, '', p);
    setPath(p);
  };
  return [path, go];
}

export default function App() {
  const [path, go] = usePath();
  const [cart, setCart] = useState(0);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000); // constant re-renders, like a real app
    return () => clearInterval(t);
  }, []);
  const link = (p, label) => (
    <a href={p} onClick={(e) => { e.preventDefault(); go(p); }} aria-current={path === p ? 'page' : undefined}>
      {label}
    </a>
  );
  return (
    <>
      <header className="top">
        <span className="brand">Pantry</span>
        <nav>{link('/', 'Shop')}{link('/account', 'Account')}</nav>
        <span className="cart" data-testid="cart">Cart: {cart}</span>
      </header>
      <main>
        {path === '/account' ? (
          <Account />
        ) : (
          <>
            <section className="intro">
              <h1>Weekly staples</h1>
              <p className="clock">Prices updated {now.toLocaleTimeString()}</p>
            </section>
            <section className="products">
              {PRODUCTS.map((p) => (
                <ProductCard key={p.id} product={p} onAdd={() => setCart((c) => c + 1)} />
              ))}
            </section>
          </>
        )}
      </main>
    </>
  );
}
