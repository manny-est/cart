// Result identity follows authoritative transitions, not snapshots or audio.
export class Celebration {
  constructor(root, { reduced = false } = {}) {
    this.root = root; this.reduced = reduced; this.seen = new Set(); this.live = false;
  }
  disconnect() { this.live = false; this.clear(); }
  clear() { this.root.replaceChildren(); this.root.hidden = true; this.root.className = ''; }
  update(state) {
    const m = state?.competition ?? state;
    if (state?.mode !== 'vs' || !['ROUND_RESULT', 'MATCH_RESULT'].includes(m.phase) || m.aborted) {
      this.live = true; this.clear(); return;
    }
    const final = m.phase === 'MATCH_RESULT', winner = final ? m.winner : m.result?.winner;
    const key = `${m.matchId}:${m.roundId}:${m.phase}`;
    if (this.key === key && !this.root.hidden) return;
    this.key = key;
    this.clear(); this.root.hidden = false;
    this.root.className = `celebration ${final ? 'match-victory' : 'round-victory'} ${winner ?? 'draw'}`;
    const label = document.createElement('p'), title = document.createElement('h1'), score = document.createElement('p');
    label.textContent = final ? 'FINAL RESULT' : `ROUND ${m.round}`;
    title.textContent = winner ? `${winner.toUpperCase()} ${final ? 'WINS THE MATCH!' : 'wins the round'}` : final ? 'MATCH DRAW' : 'Round draw';
    score.textContent = `RED ${m.scores?.red ?? 0} — ${m.scores?.blue ?? 0} BLUE`;
    this.root.append(label, title, score);
    // Initial connection/recovery shows the result without replaying its flourish.
    const animate = this.live && !this.seen.has(key) && !this.reduced;
    this.seen.add(key); if (this.seen.size > 32) this.seen.delete(this.seen.values().next().value);
    if (animate && winner) {
      this.root.classList.add('flourish');
      const confetti = document.createElement('div'); confetti.className = 'confetti'; confetti.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < (final ? 64 : 12); i++) {
        const p = document.createElement('i');
        p.style.setProperty('--x', `${(i * 37) % 100}%`);
        p.style.setProperty('--delay', `${(i % 9) * .07}s`);
        p.style.setProperty('--drift', `${(i % 2 ? 1 : -1) * (25 + i % 80)}px`);
        confetti.append(p);
      }
      this.root.append(confetti);
      // CSS animations terminate; remove spent particles without another timer.
      confetti.lastChild.addEventListener('animationend', () => confetti.remove(), { once: true });
    }
    this.live = true;
  }
}
