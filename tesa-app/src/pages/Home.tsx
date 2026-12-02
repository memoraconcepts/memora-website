import { Link } from 'react-router-dom';
import { ugx, useMenu } from '../lib';
import { Icon, Loading } from '../ui';

export default function Home() {
  const { trades, items, settings } = useMenu();
  return (
    <div className="web">
      <header className="wnav">
        <img className="wlogo" src="/logo-navy.png" alt="Tesa" />
        <nav><a href="#services">Services and prices</a><a href="#how">How it works</a><Link to="/pro">For technicians</Link></nav>
        <Link className="btn sm" to="/app">Book a technician</Link>
      </header>

      <section className="whero">
        <div className="col">
          <span className="eyebrow">Kampala · now in Ntinda</span>
          <h1>Vetted technicians. Fair, fixed prices. Pay only when it works.</h1>
          <p className="lead">Electricians, plumbers, solar and more. Every Tesa technician is ID-checked, police-cleared and trade-tested.</p>
          <div className="wticks">
            <span><Icon name="shield" size={18} /> Police-cleared</span>
            <span><Icon name="tag" size={18} /> Price before work</span>
            <span><Icon name="wallet" size={18} /> Money held by Tesa</span>
          </div>
          <div><Link className="btn camel" to="/app">Book now</Link></div>
        </div>
      </section>

      <section className="wsec" id="services">
        <div className="whead"><h2 className="wh2">Services and prices</h2>
          <p>Fixed labour prices for common jobs. Bigger jobs start with a site visit{settings ? ' (' + ugx(settings.site_visit_fee) + ', credited to the job)' : ''} and a quote you approve.</p></div>
        {!trades.length ? <Loading /> : <div className="wgrid">
          {trades.map((t) => {
            const its = items.filter((i) => i.trade_id === t.id);
            const from = Math.min(...its.filter((i) => i.price).map((i) => i.price!));
            return (
              <Link key={t.id} className="wsvc" to="/app">
                <span className="ic"><Icon name={t.icon} /></span><b>{t.name}</b>
                <small>{its.slice(0, 3).map((i) => i.name).join(', ')}</small>
                <span className="from">{isFinite(from) ? 'From ' + ugx(from) : 'Quoted on site'}</span>
              </Link>
            );
          })}
        </div>}
      </section>

      <section className="wsec alt" id="how">
        <div className="whead"><h2 className="wh2">How it works</h2></div>
        <div className="wgrid">
          <div className="wstep"><span className="n">1</span><b>Book and pay Tesa</b><p>Pick the job and a time. Pay by mobile money. Tesa holds the money.</p></div>
          <div className="wstep"><span className="n">2</span><b>A vetted technician comes</b><p>They show the gate code from your app, so you know it is the right person.</p></div>
          <div className="wstep"><span className="n">3</span><b>Approve any parts</b><p>Parts are listed with receipts. Nothing is bought without your OK.</p></div>
          <div className="wstep dark"><span className="n">4</span><b>Confirm, then we pay them</b><p>Not happy? Report a problem and the money stays on hold until we fix it.</p></div>
        </div>
      </section>

      <section className="wband">
        <div><h2>Are you a skilled technician?</h2><p>Get steady jobs near you and keep 85% of labour, 100% of parts and tips.</p></div>
        <Link className="btn" to="/pro">Apply to Tesa Pro</Link>
      </section>

      <footer className="wfoot">
        <div><img src="/logo-camel.png" alt="Tesa" /><p>Vetted technicians for Kampala homes and businesses.</p></div>
        <div><b>Customers</b><Link to="/app">Book a technician</Link><Link to="/app/jobs">Track a booking</Link></div>
        <div><b>Technicians</b><Link to="/pro">Tesa Pro</Link></div>
        <div><b>Tesa team</b><Link to="/admin">Team sign-in</Link></div>
      </footer>
    </div>
  );
}
