const PATHS = {
  back: 'M15 5l-7 7 7 7',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3',
  split: 'M12 3v18M8 7H4v10h4M16 7h4v10h-4',
  cutLeft: 'M12 3v18M16 7h4v10h-4M8 7H7M4 7v1M4 11v2M4 16v1h1M8 17H7',
  cutRight: 'M12 3v18M8 7H4v10h4M16 7h1M20 7v1M20 11v2M20 16v1h-1M16 17h1',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  freeze: 'M5 5h14v14H5zM10 9v6M14 9v6',
  mirror: 'M12 3v18M9 7L4 17h5zM15 7l5 10h-5z',
  turn: 'M20 11a8 8 0 10-2.3 6M20 5v6h-6',
  copy: 'M8 8h12v12H8zM16 8V4H4v12h4',
  left: 'M4 5v14M20 12H9M13 8l-4 4 4 4',
  right: 'M20 5v14M4 12h11M11 8l4 4-4 4',
  snap: 'M6 4v8a6 6 0 0012 0V4h-4v8a2 2 0 01-4 0V4zM6 8h4M14 8h4',
  link: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1',
  minus: 'M5 12h14',
  plus: 'M5 12h14M12 5v14',
  fit: 'M4 6v12M20 6v12M7 12h10M10 9l-3 3 3 3M14 9l3 3-3 3',
  play: 'M7 4l13 8-13 8z',
  pause: 'M8 5v14M16 5v14',
  media: 'M4 5h16v14H4zM10 9l5 3-5 3z',
  audio: 'M9 18V6l10-2v12M9 18a3 3 0 11-6 0 3 3 0 016 0zM19 16a3 3 0 11-6 0 3 3 0 016 0z',
  text: 'M5 6V4h14v2M12 4v16M9 20h6',
  caption: 'M3 5h18v14H3zM7 12h4M13 12h4M7 15h7',
  script: 'M4 5h16M4 10h7M4 15h16M4 20h9M15 8l5 4M15 12l5-4',
  chat: 'M4 5h16v11H11l-4 4v-4H4zM8 9h8M8 12h5',
  seen: 'M2 12c3-5 6-7 10-7s7 2 10 7c-3 5-6 7-10 7s-7-2-10-7zM15 12a3 3 0 11-6 0 3 3 0 016 0z',
  unseen:
    'M4 4l16 16M9 5.500c1-.3 2-.5 3-.5 4 0 7 2 10 7-1 1.700-2 3-3.200 4M6 7.500C4.500 8.600 3.200 10 2 12c3 5 6 7 10 7 1.500 0 2.800-.3 4-.8',
  effect: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z',
  transition: 'M3 6h7l4 12h7M3 18h7l1-3M13 9l1-3h7',
  filter:
    'M9 14a5 5 0 110-10 5 5 0 010 10zM15 14a5 5 0 110-10 5 5 0 010 10zM12 20a5 5 0 110-10 5 5 0 010 10z',
  magic: 'M4 20L15 9M13 7l4 4M18 3v4M16 5h4M7 4v3M5.5 5.5h3M19 14v3M17.5 15.5h3',
  send: 'M12 20V5M6 11l6-6 6 6',
  export: 'M12 15V4M8 8l4-4 4 4M5 14v6h14v-6',
  sound: 'M4 10v4h4l5 4V6l-5 4zM16 9a4 4 0 010 6M19 6a8 8 0 010 12',
  mute: 'M4 10v4h4l5 4V6l-5 4zM17 10l4 4M21 10l-4 4',
  keys: 'M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M8 14h8',
} as const;

export type IconName = keyof typeof PATHS;

export const Icon = ({ name }: { name: IconName }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
);

interface ButtonProps {
  icon: IconName;
  label: string;
  /** 단축키. 설명에 붙인다 */
  keys?: string;
  isOn?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

/** 그림만 있는 버튼 */
export const IconButton = ({ icon, label, keys, isOn, disabled, onClick }: ButtonProps) => (
  <button
    type="button"
    className="icon-button"
    aria-label={label}
    aria-pressed={isOn}
    title={keys ? `${label} (${keys})` : label}
    disabled={disabled}
    onClick={onClick}
  >
    <Icon name={icon} />
  </button>
);
