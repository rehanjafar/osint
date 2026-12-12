// The outline never intercepts clicks. The underlying controls stay usable.
export function setupGuide() {
  const byId = id => document.getElementById(id)
  const launch = byId('tour')
  if (!launch || byId('guide')) return
  const key = 'seismicworld.guide.v2'
  const steps = [
    ['map', 'Explore the map', 'Select a marker to inspect an event. Choose Globe to rotate Earth. Use + and − to zoom, or Home to reset the view.'],
    ['results', 'Find an event', 'Choose a row to centre the map on that event. The last column shows depth in kilometres when reported.'],
    ['inspector', 'Check the source', 'Compare the location and date with the original report. Follow the source link when one is available.'],
    ['layers', 'Filter the catalogue', 'Open Filters and switch one layer off. Check which markers disappear, then switch it back on.'],
    ['scale', 'Change the time scale', 'Choose a day, month, year or century. Try a broader scale to see how the available records change.'],
    ['timeline', 'Move through time', 'Drag the slider or use the arrow keys. To find the Lisbon earthquake, choose Day and set the date to 1 November 1755.'],
    ['live', 'Return to today', 'Use Live to return to today in UTC and refresh the feed. You can reopen this guide anytime from the tour button.']
  ]

  const ring = document.createElement('div')
  ring.id = 'guide-spotlight'
  ring.setAttribute('aria-hidden', 'true')
  const card = document.createElement('div')
  card.id = 'guide'
  card.setAttribute('role', 'dialog')
  card.setAttribute('aria-labelledby', 'tour-title')
  card.setAttribute('aria-describedby', 'tour-text')
  card.innerHTML = `
    <div class="guide-body">
      <div class="guide-bar">
        <span id="tour-count"></span>
        <button type="button" id="tour-skip">Skip tour</button>
      </div>
      <div class="guide-track" aria-hidden="true"><span></span></div>
      <div aria-live="polite" aria-atomic="true">
        <h2 id="tour-title" tabindex="-1"></h2>
        <p id="tour-text"></p>
      </div>
      <div class="guide-bar">
        <button type="button" id="tour-practice">Try it</button>
        <button type="button" id="tour-back">Back</button>
        <button type="button" id="tour-next">Next</button>
      </div>
    </div>`
  ring.hidden = card.hidden = true
  document.body.append(ring, card)
  launch.setAttribute('aria-controls', 'guide')
  launch.setAttribute('aria-haspopup', 'dialog')
  const next = byId('tour-next')
  const back = byId('tour-back')
  const practice = byId('tour-practice')
  let index, target, frame

  // Prefer a side with space for the whole card. For a full-width map on
  // a short screen, dock against the edge furthest from the target centre.
  function position() {
    if (card.hidden) return
    const w = document.documentElement.clientWidth
    const h = window.innerHeight
    const clamp = (n, max) => Math.max(12, Math.min(n, max - 12))
    const r = target.getBoundingClientRect()
    const left = Math.max(4, r.left - 6), right = Math.min(w - 4, r.right + 6)
    const top = Math.max(4, r.top - 6), bottom = Math.min(h - 4, r.bottom + 6)
    const x = (left + right) / 2, y = (top + bottom) / 2
    const width = card.offsetWidth, height = card.offsetHeight
    const gap = 16
    let cx = x - width / 2, cy = y - height / 2, edge
    if (right + gap + width <= w - 12) {
      cx = right + gap
      edge = 'left'
    } else if (left - gap - width >= 12) {
      cx = left - gap - width
      edge = 'right'
    } else if (h - bottom >= top) {
      cy = bottom + gap
      edge = 'top'
    } else {
      cy = top - height - gap
      edge = 'bottom'
    }
    cx = clamp(cx, w - width)
    cy = clamp(cy, h - height)
    const visible = right > left && bottom > top
    ring.hidden = !visible
    Object.assign(ring.style, {
      left: left+'px', top: top+'px', width: (right-left)+'px', height: (bottom-top)+'px'
    })
    card.style.left = cx+'px'
    card.style.top = cy+'px'
    card.dataset.edge = visible ? edge : ''
    card.style.setProperty('--tip-x', clamp(x-cx, width)+'px')
    card.style.setProperty('--tip-y', clamp(y-cy, height)+'px')
  }
  function schedule() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(position)
  }
  const observer = new ResizeObserver(schedule)
  function show(i) {
    index = i
    const [id, title, text] = steps[i]
    target = byId(id) || byId('map') || launch
    byId('tour-count').textContent = 'Quick tour  ·  '+(i+1)+' / '+steps.length
    byId('tour-title').textContent = title
    byId('tour-text').textContent = text
    card.querySelector('.guide-track span').style.width = 100*(i+1)/steps.length+'%'
    next.textContent = i === steps.length-1 ? 'Explore map' : 'Next'
    back.hidden = i === 0
    practice.setAttribute('aria-controls', target.id)
    card.hidden = false
    const r = target.getBoundingClientRect()
    if (r.top < 8 || r.bottom > innerHeight - 8) {
      target.scrollIntoView({block:r.height > innerHeight/2 ? 'start' : 'center', inline:'nearest', behavior:'instant'})
    }
    observer.disconnect()
    observer.observe(target)
    observer.observe(card)
    position()
    byId('tour-title').focus({preventScroll:true})
    card.querySelector('.guide-body').scrollTop = 0
  }
  function close() {
    card.hidden = ring.hidden = true
    observer.disconnect()
    cancelAnimationFrame(frame)
    window.removeEventListener('scroll', schedule, true)
    window.removeEventListener('resize', schedule)
    document.removeEventListener('keydown', escape)
    try { localStorage.setItem(key, 'done') } catch {}
    launch.focus({preventScroll:true})
  }
  function escape(event) {
    if (event.key === 'Escape' && !event.defaultPrevented) close()
  }
  practice.onclick = () => {
    if (target.id === 'layers') target.open = true
    const control = target.matches('input,button,select') ? target :
      target.querySelector('#mapGlobe,#report') ||
      target.querySelector('input:not(:disabled),button:not(:disabled),a[href],[tabindex="0"]') || target
    if (control.tabIndex < 0 && !control.hasAttribute('tabindex')) {
      control.setAttribute('tabindex','-1')
      control.addEventListener('blur', () => control.removeAttribute('tabindex'), {once:true})
    }
    control.scrollIntoView({block:'nearest', inline:'nearest'})
    control.focus({preventScroll:true})
    schedule()
  }
  byId('tour-skip').onclick = close
  back.onclick = () => show(index-1)
  next.onclick = () => index === steps.length-1 ? close() : show(index+1)
  launch.onclick = () => {
    window.addEventListener('scroll', schedule, true)
    window.addEventListener('resize', schedule)
    document.addEventListener('keydown', escape)
    show(0)
  }
  let done = false
  try { done = localStorage.getItem(key) === 'done' } catch {}
  if (!done && !location.search && !location.hash) launch.onclick()
}
