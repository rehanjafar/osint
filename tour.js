(() => {
  const launch = document.getElementById('tour')
  if (!launch) return
  const storageKey = 'seismicworld.tour.v1'
  const steps = [
    ['01', 'Pick an earthquake', 'Select a dot on the map or search the event log by place. The evidence panel shows the USGS report and any nearby EMSC reports.', 'Try the largest event first.'],
    ['02', 'Check who reported it', 'Two catalogues can credit the same agency. “Shared origin likely” flags that overlap. A candidate is a possible match, not independent confirmation.', 'Reduce the radius to see which matches hold up.'],
    ['03', 'Replay the week', 'Press Play or drag the timeline to move through earthquake origin times. Use End to return to the full snapshot.', 'Open Revisions to see what agencies actually changed between captures.'],
    ['04', 'Explore nearby hazards', 'Hazard signals compares earthquakes with observations from NASA. A nearby storm or eruption is a lead to explore, not evidence of a cause.', 'Reopen this guide anytime with Quick tour.']
  ]
  const sheet = document.createElement('style')
  sheet.textContent = `
    #guide {width:min(436px,92vw);max-height:90dvh;overflow:auto;box-sizing:border-box;padding:clamp(18px,4vw,30px);background:#131e23;color:#ecf4f6;border:1px solid #395158;border-radius:18px;box-shadow:0 28px 90px #0009}
    #guide::backdrop{background:#03090baf;backdrop-filter:blur(3px)}
    #guide h2{font:600 clamp(23px,5vw,30px)/1.15 system-ui;letter-spacing:-.04em;margin:18px 0 12px}
    #guide p{font:15px/1.55 system-ui;color:#d2dde0;margin:0 0 14px;max-width:none}
    #guide .hint{font-size:14px;color:#9ed8c9;margin:0 0 26px}
    #guide .row{display:flex;align-items:center;gap:9px;justify-content:space-between}
    #guide button{width:auto;height:auto;border:1px solid #496065;border-radius:8px;padding:10px 15px;min-height:42px;font:500 14px system-ui;cursor:pointer;background:none;color:inherit}
    #guide #tour-skip{border:0;color:#bdcbd0;padding:6px}
    #guide #tour-next{background:#87eacb;border-color:#87eacb;color:#0d2321;font-weight:650;margin-left:auto}
    #guide button:focus-visible{outline:2px solid white;outline-offset:3px}
    #guide .step{letter-spacing:.1em;font:12px monospace;color:#90e8d0}
    #guide progress{display:block;width:100%;height:5px;accent-color:#87eacb;margin:8px 0}
    #guide [hidden]{display:none}
  `
  document.head.append(sheet)
  const guide = document.createElement('dialog')
  guide.id = 'guide'
  guide.setAttribute('aria-labelledby','tour-title')
  guide.innerHTML = `<div class="row"><span class="step"></span><button id="tour-skip">Skip tour</button></div>
    <progress aria-label="Tour progress" max="4"></progress>
    <div aria-live="polite"><h2 id="tour-title"></h2><p></p><p class="hint"></p></div>
    <div class="row"><button id="tour-back">Back</button><button id="tour-next" autofocus>Next</button></div>`
  document.body.append(guide)
  const find = s => guide.querySelector(s)
  let index
  function show(i) {
    index = i
    const [step,title,body,hint] = steps[i]
    find('.step').textContent = 'QUICK TOUR   ' + step + ' / 04'
    find('progress').value = i + 1
    find('h2').textContent = title
    find('p').textContent = body
    find('.hint').textContent = hint
    find('#tour-back').hidden = i === 0
    find('#tour-next').textContent = i === 3 ? 'Explore map' : 'Next'
    if (!guide.open) guide.showModal()
    find('#tour-next').focus()
  }
  function close() {
    try { localStorage.setItem(storageKey,'done') } catch {}
    guide.close()
  }
  find('#tour-skip').onclick = close
  find('#tour-next').onclick = () => index === 3 ? close() : show(index+1)
  find('#tour-back').onclick = () => show(index-1)
  guide.oncancel = e => { e.preventDefault(); close() }
  launch.onclick = () => show(0)
  let done = false
  try { done = localStorage.getItem(storageKey) === 'done' } catch {}
  if (!done && !location.search && !location.hash) show(0)
})()
