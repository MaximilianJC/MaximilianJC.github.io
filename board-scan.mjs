// Recorded examples from the fields manifest, episodes 001, 061, 021, 066.
// The video shows the first one with three different annotation methods.
export const moves = [['e2', 'e3'], ['g1', 'f3'], ['c2', 'c4'], ['b1', 'c3']];

export function square(name) {
  return [name.charCodeAt(0) - 97, 8 - Number(name[1])];
}

function setup(board) {
  const sweep = board.querySelector('.sweep');
  let sample = 0;
  function show() {
    moves[sample].forEach((name, i) => {
      const field = i === 0 ? 'source' : 'target';
      const [x,y] = square(name);
      const mark = board.querySelector('.mark.' + field);
      mark.style.left = x * 12.5 + '%';
      mark.style.top = y * 12.5 + '%';
      board.querySelector('figcaption .' + field + ' b').textContent = name;
    });
  }
  show();
  sweep.addEventListener('animationiteration', () => {
    sample = (sample + 1) % moves.length;
    show();
  });
  if (!('IntersectionObserver' in window)) return;
  const observer = new IntersectionObserver(([entry]) => {
    board.classList.toggle('scanning', entry.isIntersecting);
  }, { threshold: .22 });
  observer.observe(board);
}

if (typeof document !== 'undefined') setup(document.querySelector('.scan-board'));
