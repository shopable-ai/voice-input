export type Direction =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'up-left'
  | 'up-right'
  | 'down-left'
  | 'down-right'
  | null;

export type MarkdownAction =
  | 'delete'
  | 'newline'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'h4'
  | 'list'
  | 'ordered-list'
  | 'todo'
  | 'quote'
  | 'bold';

export type NewlineType = 'none' | 'before' | 'after' | 'both';

export interface DirectionConfig {
  action: MarkdownAction;
  markdown: string;
  needNewline: NewlineType;
}

export interface JoystickPosition {
  x: number;
  y: number;
}

export interface JoystickGesture {
  direction: Direction;
  distance: number;
  angle: number;
}
