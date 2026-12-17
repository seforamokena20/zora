import { useEffect, useRef } from 'react';
import type { AuthMethod, MemberRole } from '../../types/zora';

interface AuthGatewayProps {
  clerkEnabled: boolean;
  onAuthenticate: (params: {
    email: string;
    fullName: string;
    method: AuthMethod;
    role: MemberRole;
    workspaceId?: string;
    brandId?: string;
  }) => Promise<void>;
}

export function AuthGateway({ clerkEnabled: _clerkEnabled, onAuthenticate }: AuthGatewayProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const heroRef = useRef<HTMLElement>(null);
  const restartRef = useRef<(() => void) | null>(null);

  const openDemoWorkspace = () =>
    void onAuthenticate({
      email: 'maya@vespera.co',
      fullName: 'Maya Lin',
      method: 'DEMO_SANDBOX',
      role: 'OWNER',
      workspaceId: 'ws_vespera_demo',
      brandId: 'brand_vespera',
    });

  useEffect(() => {
    const hero = heroRef.current;
    const canvas = canvasRef.current;
    if (!hero || !canvas) return;

    const context = canvas.getContext('2d') as CanvasRenderingContext2D;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const carColors = ['#A8432C', '#B9503A', '#8F3624', '#C2634A'];
    const imageColors = ['#E3B5A3', '#D9A58F', '#EBC8B8'];
    const labCarousel = hero.querySelector<HTMLElement>('#labC');
    const labSingle = hero.querySelector<HTMLElement>('#labS');
    const verdict = hero.querySelector<HTMLElement>('#vd');

    let width = 0;
    let height = 0;
    let floor = 0;
    let radius = 12;
    let columns: Array<{ x0: number; x1: number }> = [];
    let bodies: Array<{
      c: number; r: number; x: number; y: number; vx: number; vy: number;
      angle: number; color: string;
    }> = [];
    let queue: number[] = [];
    let spawned = [0, 0];
    let targets = [0, 0];
    let mouse = { x: -999, y: -999 };
    let lastTime = 0;
    let spawnTimer = 0;
    let accumulator = 0;
    let animationFrame = 0;
    let verdictTimer = 0;
    let resizeTimer = 0;

    const roundedRect = (x: number, y: number, w: number, h: number, r: number) => {
      context.beginPath();
      context.moveTo(x + r, y);
      context.arcTo(x + w, y, x + w, y + h, r);
      context.arcTo(x + w, y + h, x, y + h, r);
      context.arcTo(x, y + h, x, y, r);
      context.arcTo(x, y, x + w, y, r);
      context.closePath();
    };

    const setLabels = () => {
      const carouselProgress = targets[0] ? spawned[0] / targets[0] : 0;
      const imageProgress = targets[1] ? spawned[1] / targets[1] : 0;
      labCarousel?.querySelector('strong')?.replaceChildren(`${(4.62 * carouselProgress).toFixed(2)}%`);
      labCarousel?.querySelector('em')?.replaceChildren(`${Math.round(24 * carouselProgress)} posts`);
      labSingle?.querySelector('strong')?.replaceChildren(`${(1.94 * imageProgress).toFixed(2)}%`);
      labSingle?.querySelector('em')?.replaceChildren(`${Math.round(22 * imageProgress)} posts`);
    };

    const layout = () => {
      const rect = hero.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);

      const mobile = width < 720;
      floor = height - (mobile ? 215 : 120);
      const columnWidth = mobile ? width * 0.42 : Math.min(width * 0.4, 470);
      const binHeight = Math.max(170, Math.min(height * 0.3, 260));
      radius = Math.max(9, Math.min(columnWidth / 17, 17));
      const center = width / 2;
      columns = [{ x0: center - columnWidth, x1: center - 3 }, { x0: center + 3, x1: center + columnWidth }];

      const total = Math.max(16, Math.min(Math.floor(0.85 * columnWidth * binHeight / (4 * radius * radius)), 84));
      targets = [total, Math.round(total * 0.42)];

      if (labCarousel) {
        labCarousel.style.left = `${center - columnWidth / 2}px`;
        labCarousel.style.top = `${floor + 14}px`;
      }
      if (labSingle) {
        labSingle.style.left = `${center + columnWidth / 2}px`;
        labSingle.style.top = `${floor + 14}px`;
      }
      if (verdict) {
        verdict.style.left = `${center}px`;
        verdict.style.top = `${mobile ? floor + 112 : floor + 16}px`;
      }

      void binHeight;
    };

    const spawn = (columnIndex: number, instant = false) => {
      const column = columns[columnIndex];
      const bodyRadius = radius * (0.8 + Math.random() * 0.35);
      bodies.push({
        c: columnIndex,
        r: bodyRadius,
        x: column.x0 + bodyRadius + Math.random() * (column.x1 - column.x0 - 2 * bodyRadius),
        y: instant ? floor - Math.random() * 150 : -bodyRadius * 2,
        vx: (Math.random() - 0.5) * 80,
        vy: instant ? 0 : 80 + Math.random() * 120,
        angle: Math.random() * 6,
        color: columnIndex
          ? imageColors[Math.floor(Math.random() * imageColors.length)]
          : carColors[Math.floor(Math.random() * carColors.length)],
      });
      spawned[columnIndex] += 1;
      setLabels();
    };

    const showVerdict = () => verdict?.classList.add('on');

    const restart = () => {
      bodies = [];
      spawned = [0, 0];
      accumulator = 0;
      spawnTimer = 0;
      queue = [];
      verdict?.classList.remove('on');
      window.clearTimeout(verdictTimer);
      for (let index = 0; index < targets[0]; index += 1) queue.push(0);
      for (let index = 0; index < targets[1]; index += 1) queue.push(1);
      for (let index = queue.length - 1; index > 0; index -= 1) {
        const randomIndex = Math.floor(Math.random() * (index + 1));
        [queue[index], queue[randomIndex]] = [queue[randomIndex], queue[index]];
      }
      setLabels();

      if (prefersReducedMotion) {
        while (queue.length) spawn(queue.shift() ?? 0, true);
        for (let index = 0; index < 700; index += 1) step(1 / 120);
        showVerdict();
        draw();
      }
    };

    const step = (dt: number) => {
      for (const body of bodies) {
        const column = columns[body.c];
        body.vy += 1900 * dt;
        body.x += body.vx * dt;
        body.y += body.vy * dt;
        if (body.x < column.x0 + body.r) {
          body.x = column.x0 + body.r;
          body.vx *= -0.2;
        }
        if (body.x > column.x1 - body.r) {
          body.x = column.x1 - body.r;
          body.vx *= -0.2;
        }
        if (body.y > floor - body.r) {
          body.y = floor - body.r;
          if (body.vy > 0) body.vy *= -0.18;
          body.vx *= Math.pow(0.03, dt);
          if (Math.abs(body.vy) < 25) body.vy = 0;
        }
        const dx = body.x - mouse.x;
        const dy = body.y - mouse.y;
        const distance = Math.hypot(dx, dy);
        if (distance < 120 && distance > 1) {
          const force = (1 - distance / 120) * 2600 * dt;
          body.vx += (dx / distance) * force;
          body.vy += (dy / distance) * force;
        }
        body.angle += (body.vx / body.r) * dt;
      }

      for (let iteration = 0; iteration < 3; iteration += 1) {
        for (let first = 0; first < bodies.length; first += 1) {
          for (let second = first + 1; second < bodies.length; second += 1) {
            const p = bodies[first];
            const q = bodies[second];
            if (p.c !== q.c) continue;
            const ex = q.x - p.x;
            const ey = q.y - p.y;
            const rr = p.r + q.r;
            const distanceSquared = ex * ex + ey * ey;
            if (distanceSquared >= rr * rr) continue;
            const distance = Math.sqrt(distanceSquared) || 0.0001;
            const nx = ex / distance;
            const ny = ey / distance;
            const overlap = rr - distance;
            const massP = p.r * p.r;
            const massQ = q.r * q.r;
            const totalMass = massP + massQ;
            p.x -= nx * overlap * (massQ / totalMass);
            p.y -= ny * overlap * (massQ / totalMass);
            q.x += nx * overlap * (massP / totalMass);
            q.y += ny * overlap * (massP / totalMass);
            const normalVelocity = (q.vx - p.vx) * nx + (q.vy - p.vy) * ny;
            if (normalVelocity < 0) {
              const impulse = (-1.12 * normalVelocity) / (1 / massP + 1 / massQ);
              p.vx -= (impulse * nx) / massP;
              p.vy -= (impulse * ny) / massP;
              q.vx += (impulse * nx) / massQ;
              q.vy += (impulse * ny) / massQ;
            }
          }
        }
      }
    };

    function draw() {
      context.clearRect(0, 0, width, height);
      const binHeight = Math.max(170, Math.min(height * 0.3, 260));
      const top = floor - binHeight;
      for (const column of columns) {
        context.fillStyle = 'rgba(168,67,44,.05)';
        roundedRect(column.x0, top, column.x1 - column.x0, binHeight, 14);
        context.fill();
      }

      context.strokeStyle = '#E2D0B8';
      context.lineWidth = 3;
      context.lineCap = 'round';
      context.lineJoin = 'round';
      for (const column of columns) {
        context.beginPath();
        context.moveTo(column.x0, top);
        context.lineTo(column.x0, floor + 1.5);
        context.lineTo(column.x1, floor + 1.5);
        context.lineTo(column.x1, top);
        context.stroke();
      }

      context.strokeStyle = '#D6BFA0';
      context.lineWidth = 5;
      context.beginPath();
      context.moveTo(width / 2, top - 8);
      context.lineTo(width / 2, floor + 1.5);
      context.stroke();

      for (const body of bodies) {
        context.save();
        context.translate(body.x, body.y);
        context.rotate(body.angle);
        const size = body.r * 0.9;
        roundedRect(-size, -size, size * 2, size * 2, size * 0.38);
        context.fillStyle = body.color;
        context.fill();
        context.strokeStyle = 'rgba(255,255,255,.35)';
        context.lineWidth = 1.5;
        context.stroke();
        context.fillStyle = 'rgba(255,252,247,.85)';
        if (body.c === 0) {
          for (let dot = -1; dot <= 1; dot += 1) {
            context.beginPath();
            context.arc(dot * size * 0.42, size * 0.55, size * 0.11, 0, 7);
            context.fill();
          }
        } else {
          context.beginPath();
          context.arc(-size * 0.3, -size * 0.3, size * 0.2, 0, 7);
          context.fill();
        }
        context.restore();
      }

      if (mouse.y > top - 140 && mouse.y < height) {
        context.strokeStyle = 'rgba(168,67,44,.22)';
        context.setLineDash([4, 6]);
        context.lineWidth = 1.5;
        context.beginPath();
        context.arc(mouse.x, mouse.y, 120, 0, 7);
        context.stroke();
        context.setLineDash([]);
      }
    }

    const loop = (time: number) => {
      const dt = Math.min((time - lastTime) / 1000 || 0, 0.05);
      lastTime = time;
      spawnTimer += dt * 1000;
      if (queue.length && spawnTimer > 70) {
        spawnTimer = 0;
        spawn(queue.shift() ?? 0);
        if (!queue.length) verdictTimer = window.setTimeout(showVerdict, 1900);
      }
      accumulator += dt;
      while (accumulator >= 1 / 120) {
        step(1 / 120);
        accumulator -= 1 / 120;
      }
      draw();
      animationFrame = requestAnimationFrame(loop);
    };

    const onPointerMove = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      mouse = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    const onPointerLeave = () => {
      mouse = { x: -999, y: -999 };
    };
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        layout();
        restart();
      }, 200);
    };

    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('resize', onResize);

    let cancelled = false;
    const initialize = () => {
      if (cancelled) return;
      layout();
      restartRef.current = restart;
      restart();
      if (!prefersReducedMotion) animationFrame = requestAnimationFrame(loop);
    };

    if (document.fonts?.ready) {
      void document.fonts.ready.then(initialize);
    } else {
      initialize();
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(animationFrame);
      window.clearTimeout(verdictTimer);
      window.clearTimeout(resizeTimer);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  return (
    <main ref={heroRef} className="landing-hero min-h-screen overflow-hidden bg-[#FBF6EE] text-[#2A1A14]">
      <canvas ref={canvasRef} className="landing-canvas" aria-hidden="true" />

      <nav className="landing-nav" aria-label="Primary">
        <button type="button" className="landing-brand" onClick={openDemoWorkspace}>
          <span>Z</span>
          Zora
        </button>
        <div className="landing-links">
          <a href="#how">How it works</a>
          <a href="#health">Brand health</a>
          <a href="#pricing">Pricing</a>
        </div>
        <div className="landing-nav-actions">
          <button type="button" className="landing-button landing-button-ghost" onClick={openDemoWorkspace}>Sign in</button>
          <button type="button" className="landing-button landing-button-solid" onClick={openDemoWorkspace}>Start free</button>
        </div>
      </nav>

      <div className="landing-copy">
        <h1 aria-label="Put every post to the test.">
          <span className="landing-line"><span className="landing-word landing-word-0">Put</span> <span className="landing-word landing-word-1">every</span> <span className="landing-word landing-word-2">post</span></span>
          <span className="landing-line"><span className="landing-word landing-word-3">to</span> <span className="landing-word landing-word-4">the</span> <span className="landing-word landing-word-5">test.</span></span>
        </h1>
        <p>Zora drops everything you've ever posted into a fair fight, then tells you what wins and how sure it is.</p>
        <div className="landing-cta">
          <button type="button" className="landing-button landing-button-solid" onClick={openDemoWorkspace}>Start free</button>
          <button type="button" className="landing-button landing-button-ghost" onClick={openDemoWorkspace}>See a sample brand</button>
        </div>
      </div>

      <div className="landing-label" id="labC">
        <small>Carousels</small>
        <strong>0.00%</strong>
        <em>0 posts</em>
      </div>
      <div className="landing-label" id="labS">
        <small>Single images</small>
        <strong>0.00%</strong>
        <em>0 posts</em>
      </div>
      <div className="landing-verdict" id="vd">
        <b>Carousels win, 2.4× the engagement</b>
        <div className="landing-verdict-row">
          <span>Low confidence · 46 posts</span>
          <button type="button" id="again" onClick={() => restartRef.current?.()}>
            Drop them again
          </button>
        </div>
      </div>

      <style>{`
        .landing-hero { position: relative; min-height: max(100vh, 780px); display: flex; flex-direction: column; isolation: isolate; }
        .landing-canvas { position: absolute; inset: 0; width: 100%; height: 100%; z-index: -1; }
        .landing-nav { display:flex; align-items:center; justify-content:space-between; padding:22px clamp(20px,5vw,64px); }
        .landing-brand { display:flex; align-items:center; gap:12px; border:0; background:transparent; color:#2A1A14; font:700 1.5rem 'Fraunces', Georgia, serif; cursor:pointer; }
        .landing-brand span { width:38px;height:38px;border-radius:12px;background:#A8432C;display:grid;place-items:center;color:#fff;font:700 1.25rem 'Fraunces',Georgia,serif;transform:rotate(-6deg);box-shadow:0 6px 16px rgba(168,67,44,.35); }
        .landing-links { display:flex;gap:30px;font-weight:500;color:#6F5C52; }
        .landing-links a:hover { color:#A8432C; }
        .landing-nav-actions { display:flex;gap:10px; }
        .landing-button { display:inline-flex;align-items:center;justify-content:center;border-radius:999px;padding:14px 26px;border:1.5px solid transparent;font:600 1rem 'Plus Jakarta Sans',sans-serif;cursor:pointer;transition:transform .25s,background .25s,border-color .25s; }
        .landing-nav-actions .landing-button { padding:9px 18px;font-size:.92rem; }
        .landing-button-solid { background:#A8432C;color:#fff;box-shadow:0 12px 26px -10px rgba(168,67,44,.75); }
        .landing-button-solid:hover { background:#7E2F1D;transform:translateY(-2px); }
        .landing-button-ghost { background:#FFFCF7;border-color:#E8DAC6;color:#2A1A14; }
        .landing-button-ghost:hover { border-color:#A8432C;color:#A8432C; }
        .landing-copy { text-align:center;padding:clamp(24px,5vh,64px) 20px 0;max-width:980px;margin:0 auto; }
        .landing-copy h1 { font:700 clamp(2.7rem,7.4vw,6.4rem)/1.02 'Fraunces',Georgia,serif;letter-spacing:-.03em; }
        .landing-line { display:block; }
        .landing-word { display:inline-block;transform-origin:50% 100%;translate:0 0;animation:landingDrop 1.15s cubic-bezier(.3,1.45,.5,1) both; }
        .landing-word-0 { --landing-rotation:-1.6deg;animation-delay:.15s }.landing-word-1 {--landing-rotation:1.2deg;animation-delay:.25s}.landing-word-2{--landing-rotation:-.8deg;animation-delay:.35s}.landing-word-3{--landing-rotation:1.5deg;animation-delay:.45s}.landing-word-4{--landing-rotation:-1.2deg;animation-delay:.55s}.landing-word-5{--landing-rotation:1deg;animation-delay:.65s}
        @keyframes landingDrop { from{translate:0 -85vh;rotate:-16deg;opacity:0}35%{opacity:1}to{translate:0 0;rotate:var(--landing-rotation)} }
        .landing-copy > p { margin:26px auto 0;max-width:34em;font-size:clamp(1.05rem,1.6vw,1.25rem);line-height:1.6;color:#6F5C52;opacity:0;animation:landingFade .9s 1.1s forwards; }
        .landing-cta { margin-top:30px;display:flex;flex-wrap:wrap;gap:14px;justify-content:center;opacity:0;animation:landingFade .9s 1.25s forwards; }
        @keyframes landingFade { to{opacity:1} }
        .landing-label { position:absolute;transform:translateX(-50%);text-align:center;min-width:120px;opacity:0;animation:landingFade .8s 1.6s forwards; }
        .landing-label small { display:block;font-weight:600;color:#6F5C52; }.landing-label strong{display:block;font:700 clamp(1.6rem,3.4vw,2.4rem)/1.1 'Fraunces',Georgia,serif;font-variant-numeric:tabular-nums}.landing-label em{font-style:normal;color:#6F5C52;font-size:.92rem}.landing-label#labC strong{color:#A8432C}
        .landing-verdict { position:absolute;transform:translateX(-50%) scale(.5) rotate(-5deg);opacity:0;pointer-events:none;background:#FFFCF7;border:1px solid #E8DAC6;border-radius:22px;padding:12px 18px;text-align:center;box-shadow:0 22px 40px -22px rgba(126,47,29,.6);white-space:nowrap;z-index:5; }
        .landing-verdict.on { opacity:1;transform:translateX(-50%) scale(1) rotate(-2deg);pointer-events:auto;transition:transform .8s cubic-bezier(.34,1.7,.64,1),opacity .3s; }.landing-verdict b{display:block;font:700 1.25rem 'Fraunces',Georgia,serif}.landing-verdict-row{margin-top:8px;display:flex;gap:8px;align-items:center;justify-content:center}.landing-verdict-row span{padding:4px 11px;border-radius:99px;font-size:.78rem;font-weight:600;background:#DDEAD6;color:#3F6B3A}.landing-verdict-row button{border:0;background:#E8DAC6;color:#7E2F1D;font:600 .78rem 'Plus Jakarta Sans',sans-serif;padding:5px 11px;border-radius:99px;cursor:pointer}
        @media (max-width:720px){.landing-links{display:none}.landing-nav-actions .landing-button-ghost{display:none}.landing-nav{padding:16px 18px}.landing-nav-actions{margin-left:auto}.landing-copy{padding-top:36px}.landing-copy h1{font-size:clamp(2.7rem,14vw,4.6rem)}.landing-verdict{white-space:normal;width:min(340px,calc(100vw - 32px))}.landing-verdict-row{flex-wrap:wrap}}
        @media (prefers-reduced-motion:reduce){.landing-word,.landing-copy>p,.landing-cta,.landing-label{animation-duration:.01ms!important;animation-delay:0s!important;transition-duration:.01ms!important}}
      `}</style>
    </main>
  );
}
