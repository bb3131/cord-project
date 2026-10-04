const Base = ({ children, size = 20, color = 'currentColor' }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
export const IconChannel = p => <Base {...p}><path d="M4 6h16M4 12h16M4 18h16" /></Base>
export const IconSearch = p => <Base {...p}><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></Base>
export const IconBell = p => <Base {...p}><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></Base>
export const IconPin = p => <Base {...p}><path d="m12 17 5-5V5l2-2H5l2 2v7l5 5ZM12 17v4" /></Base>
export const IconMembers = p => <Base {...p}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></Base>
export const IconSend = p => <Base {...p}><path d="m22 2-7 20-4-9-9-4Z" /><path d="M22 2 11 13" /></Base>
export const IconPlus = p => <Base {...p}><path d="M12 5v14M5 12h14" /></Base>
