// Project details have one model, so horizontal dragging here can only
// orbit the camera. The gallery has separate navigation and never calls this.
export function inspectModel(surface, onChange) {
  let drag, angle = 0;
  surface.classList.add('inspectable');
  surface.tabIndex = 0;
  surface.setAttribute('aria-description', 'Drag horizontally or use the arrow keys to rotate. Home resets the view.');
  function rotate(next) {
    angle = next;
    onChange(angle);
  }
  surface.addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight', 'Home'].includes(e.key)) return;
    e.preventDefault();
    rotate(e.key === 'Home' ? 0 : angle + (e.key === 'ArrowLeft' ? 1 : -1) * Math.PI / 12);
  });
  surface.addEventListener('dragstart', e => e.preventDefault());
  surface.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, start: angle, width: surface.clientWidth };
  });
  surface.addEventListener('pointermove', e => {
    if (e.pointerId !== drag?.id) return;
    const dx = e.clientX - drag.x, dy = Math.abs(e.clientY - drag.y);
    if (!drag.active) {
      if (Math.max(Math.abs(dx), dy) < 5) return;
      if (dy >= Math.abs(dx)) { drag = null; return; }
      surface.setPointerCapture(e.pointerId);
      drag.active = true;
    }
    rotate(drag.start - Math.PI * dx / Math.min(drag.width, 600));
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    surface.addEventListener(event, e => {
      if (e.pointerId !== drag?.id || (event === 'lostpointercapture' && e.target !== surface)) return;
      drag = null;
    });
  }
}
