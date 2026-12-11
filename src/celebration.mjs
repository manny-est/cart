import {craneDebrief} from "./crane-debrief.mjs";
// Result identity follows authoritative transitions, not snapshots or audio.
export class Celebration {
  constructor(root, { reduced = false } = {}) {
    this.root = root; this.reduced = reduced; this.seen = new Set(); this.live = false;
  }
  disconnect() { this.live = false; this.clear(); }
  clear() { this.root.replaceChildren(); this.root.hidden = true; this.root.className = ''; }
  update(state) {
    if(state?.mode==='crane'){
      if(!state.result){this.live=true;this.clear();return}
      const key=state.result.id;if(this.key===key&&!this.root.hidden)return;
      this.key=key;this.clear();this.root.hidden=false;this.root.className='celebration match-victory '+(state.result.kind==='success'?'blue':'draw');
      const title=document.createElement('h1'),info=document.createElement('p');title.textContent=state.result.kind==='success'?'SHIP LOADED!':state.result.kind==='timeout'?'TIME EXPIRED':'ROUND ENDED';info.textContent=`${state.result.loaded}/${state.result.target} loaded · ${state.result.lost} lost · ${Math.ceil(state.result.remainingMs/1000)} seconds left`;this.root.append(title,info);const debrief=craneDebrief(state.result),verdict=document.createElement('p'),next=document.createElement('p');verdict.className='crane-verdict';verdict.textContent=debrief.verdict;next.textContent=debrief.next;this.root.append(verdict,next);if(debrief.zeroLoss){const badge=document.createElement('span');badge.className='crane-zero-loss';badge.textContent='◆ Zero-loss shipment';this.root.append(badge);}const records=state.result.records;if(records){const note=document.createElement('p');note.className='crane-records';if(records.eligible){const seconds=(records.best.bestTimeMs/1000).toFixed(1);note.textContent=`${!records.previous?'First local crew record':records.newBestTime?'New crew time best!':records.newFewestLosses?'New low-loss best!':'Local crew best'} · Fastest ${seconds}s · Fewest losses ${records.best.fewestLosses}${records.previous?` · Time versus previous best: ${((records.elapsedMs-records.previous.bestTimeMs)/1000).toFixed(1)}s`:''}`;}else note.textContent=`${{practice:'Practice', 'admin-test':'Admin-test',legacy:'Unverified legacy run',unfinished:'Incomplete shipment'}[records.reason]??'Unranked run'} · excluded from crew records`;this.root.append(note);}if(state.practice){const practice=document.createElement('p');practice.textContent='Practice shipment';this.root.append(practice);}
      if(this.live&&!this.reduced&&!this.seen.has(key)&&state.result.kind==='success'){const confetti=document.createElement('div');confetti.className='confetti';for(let i=0;i<48;i++){const p=document.createElement('i');p.style.setProperty('--x',`${i*37%100}%`);p.style.setProperty('--delay',`${i%9*.07}s`);p.style.setProperty('--drift',`${i%2?70:-70}px`);confetti.append(p)}this.root.append(confetti);confetti.lastChild.addEventListener('animationend',()=>confetti.remove(),{once:true})}
      this.seen.add(key);while(this.seen.size>32)this.seen.delete(this.seen.values().next().value);this.live=true;return;
    }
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
