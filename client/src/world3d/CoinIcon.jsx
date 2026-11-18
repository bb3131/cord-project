// DuckCoin simgesi: her yazı tipinde görünmesi için emoji yerine CSS ile çizilir.
export default function CoinIcon({ size = 18 }) {
  return <span aria-hidden="true" style={{
    display: 'inline-grid', width: size, height: size, flex: `0 0 ${size}px`, placeItems: 'center', borderRadius: '50%',
    background: 'radial-gradient(circle at 35% 30%, #fff3b0 0 18%, #ffd75e 40%, #e0a800 100%)',
    boxShadow: 'inset 0 0 0 2px #b7860b, 0 1px 3px rgba(0,0,0,.35)', color: '#7a5200',
    font: `900 ${Math.round(size * 0.55)}px/1 "DM Sans", system-ui, sans-serif`, verticalAlign: 'middle',
  }}>D</span>
}
