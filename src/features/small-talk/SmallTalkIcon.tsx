/** Consistent 24px stroke icons for Small Talk actions. Button labels remain on the buttons. */
export type SmallTalkIconName =
  | 'duplicate' | 'star' | 'eye' | 'eye-off' | 'edit' | 'trash' | 'printer'
  | 'font-increase' | 'font-decrease' | 'clipboard' | 'globe' | 'settings' | 'arrow-up' | 'arrow-down'
  | 'arrow-left' | 'arrow-right' | 'plus' | 'minus' | 'play' | 'pause' | 'skip' | 'restart'
  | 'sort' | 'copy' | 'paste' | 'check' | 'close' | 'translate' | 'presentation' | 'volume' | 'stop' | 'answered-only' | 'all-questions' | 'clipboard-report';

export function SmallTalkIcon({ name, filled = false }: { name: SmallTalkIconName; filled?: boolean }) {
  return <svg aria-hidden="true" focusable="false" width="21" height="21" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    {name === 'duplicate' && <><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/><path d="M14 11v6m-3-3h6"/></>}
    {name === 'star' && <path fill={filled ? 'currentColor' : 'none'} d="m12 2 3.1 6.4 7.1 1-5.1 5 .9 7.1L12 18.2l-6 3.3.9-7.1-5.1-5 7.1-1L12 2Z"/>}
    {name === 'font-increase' && <><path d="M3 19 9 5l6 14M5.2 14h7.6M19 5v8m-4-4h8"/></>}
    {name === 'font-decrease' && <><path d="M3 19 9 5l6 14M5.2 14h7.6M16 9h7"/></>}
    {name === 'eye' && <><path d="M2 12s3.7-7 10-7 10 7 10 7-3.7 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></>}
    {name === 'eye-off' && <><path d="M10.6 5.1A11.6 11.6 0 0 1 12 5c6.3 0 10 7 10 7a14 14 0 0 1-3.1 3.7M6.5 6.5C3.7 8.4 2 12 2 12s3.7 7 10 7c1.5 0 2.9-.4 4.1-1"/><path d="m3 3 18 18"/></>}
    {name === 'edit' && <><path d="M12 20h9M4 20l4.5-1 11-11a2 2 0 0 0-3-3l-11 11L4 20Z"/><path d="m14.5 7.5 3 3"/></>}
    {name === 'trash' && <><path d="M3 6h18M8 6V4h8v2m3 0-1 15H6L5 6"/><path d="M10 10v7m4-7v7"/></>}
    {name === 'printer' && <><path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 15h12v6H6zM18 12h.01"/></>}
    {name === 'clipboard' && <><rect x="5" y="5" width="14" height="17" rx="2"/><path d="M9 5V3h6v2M9 10h6m-6 4h6m-6 4h4"/></>}
    {name === 'globe' && <><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2c-5 5-5 15 0 20m0-20c5 5 5 15 0 20"/></>}
    {name === 'settings' && <><path d="M10 2h4l.7 2.3 2 1.2 2.4-.5 2 3.5-1.8 1.7v2.4l1.8 1.7-2 3.5-2.4-.5-2 1.2L14 21h-4l-.7-2.3-2-1.2-2.4.5-2-3.5 1.8-1.7v-2.4L2.9 8.7l2-3.5 2.4.5 2-1.2L10 2Z"/><circle cx="12" cy="11.5" r="3"/></>}
    {name === 'arrow-up' && <><path d="m12 19 0-14m-6 6 6-6 6 6"/></>}
    {name === 'arrow-down' && <><path d="M12 5v14m-6-6 6 6 6-6"/></>}
    {name === 'arrow-left' && <path d="M20 12H4m7-7-7 7 7 7"/>}
    {name === 'arrow-right' && <path d="M4 12h16m-7-7 7 7-7 7"/>}
    {name === 'plus' && <path d="M12 5v14M5 12h14"/>}
    {name === 'minus' && <path d="M5 12h14"/>}
    {name === 'play' && <path fill="currentColor" stroke="none" d="m7 4 13 8-13 8V4Z"/>}
    {name === 'pause' && <><rect x="5" y="4" width="5" height="16" rx="1"/><rect x="14" y="4" width="5" height="16" rx="1"/></>}
    {name === 'skip' && <><path d="m4 5 8 7-8 7V5Zm9 0 8 7-8 7V5Z"/><path d="M22 5v14"/></>}
    {name === 'restart' && <><path d="M3 11a9 9 0 1 1 3 7M3 4v7h7"/></>}
    {name === 'sort' && <><path d="M7 19V5m-4 4 4-4 4 4m6-4v14m-4-4 4 4 4-4"/></>}
    {name === 'volume' && <><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7m3-10a9 9 0 0 1 0 13"/></>}
    {name === 'stop' && <rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor" stroke="none"/>}
    {name === 'clipboard-report' && <><rect x="5" y="5" width="14" height="17" rx="2"/><path d="M9 5V3h6v2M9 10h6m-6 4h6m-6 4h3"/><path d="m14 18 1.5 1.5 3-3"/></>}
    {name === 'answered-only' && <><path d="M20.5 11.5a8.5 8.5 0 0 1-8.5 8.5 8.6 8.6 0 0 1-3.8-.9L3 20l1.2-4.7A8.5 8.5 0 1 1 20.5 11.5Z"/><path d="m8 11.7 2.6 2.6 5.4-5.4"/></>}
    {name === 'all-questions' && <><path d="M20.5 11.5a8.5 8.5 0 0 1-8.5 8.5 8.6 8.6 0 0 1-3.8-.9L3 20l1.2-4.7A8.5 8.5 0 1 1 20.5 11.5Z"/><path d="M8.5 11.5h7"/></>}
    {name === 'copy' && <><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></>}
    {name === 'paste' && <><path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><rect x="9" y="2" width="6" height="4" rx="1"/><path d="M12 12v7m-3-3 3 3 3-3M16 9h5"/></>}
    {name === 'presentation' && <><rect x="3" y="4" width="18" height="15" rx="2"/><path d="M8 22h8M12 19v3m-3-13h6m-6 4h6"/></>}
    {name === 'translate' && <><path d="M3 5h13M9.5 3v2M5 9c1.4 4.1 4.6 7 9 8M14 8c-.6 4.3-4.1 8-9 10"/><path d="m13 21 4-10 4 10m-6.7-3h5.4"/></>}
    {name === 'check' && <path d="m4 12 5 5L20 6"/>}
    {name === 'close' && <path d="M5 5 19 19M19 5 5 19"/>}
  </svg>;
}
