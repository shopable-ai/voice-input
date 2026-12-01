import { Direction, DirectionConfig } from '../types/direction';

/**
 * 根据角度计算方向
 * @param angle 角度 (0-360)，0° = 右，90° = 下，180° = 左，270° = 上
 * @returns 方向
 */
export const getDirectionFromAngle = (angle: number): Direction => {
  // 将角度转换为 0-360 范围
  const normalizedAngle = ((angle % 360) + 360) % 360;

  // 角度范围定义 (顺时针，0° = 右)
  // ↑ up:         67.5° - 112.5°
  // → right:      337.5° - 22.5°
  // ↓ down:       247.5° - 292.5°
  // ← left:       157.5° - 202.5°
  // ↗ up-right:   22.5° - 67.5°
  // ↘ down-right: 292.5° - 337.5°
  // ↙ down-left:  202.5° - 247.5°
  // ↖ up-left:    112.5° - 157.5°

  if (normalizedAngle >= 67.5 && normalizedAngle < 112.5) {
    return 'down';
  }
  if (normalizedAngle >= 22.5 && normalizedAngle < 67.5) {
    return 'down-right';
  }
  if (
    (normalizedAngle >= 337.5 && normalizedAngle <= 360) ||
    (normalizedAngle >= 0 && normalizedAngle < 22.5)
  ) {
    return 'right';
  }
  if (normalizedAngle >= 292.5 && normalizedAngle < 337.5) {
    return 'up-right';
  }
  if (normalizedAngle >= 247.5 && normalizedAngle < 292.5) {
    return 'up';
  }
  if (normalizedAngle >= 202.5 && normalizedAngle < 247.5) {
    return 'up-left';
  }
  if (normalizedAngle >= 157.5 && normalizedAngle < 202.5) {
    return 'left';
  }
  if (normalizedAngle >= 112.5 && normalizedAngle < 157.5) {
    return 'down-left';
  }

  return null;
};

/**
 * 方向映射配置
 */
export const DIRECTION_MAP: Record<string, DirectionConfig> = {
  up: { action: 'delete', markdown: '', needNewline: 'none' },
  down: { action: 'newline', markdown: '\n\n', needNewline: 'none' },
  left: { action: 'h2', markdown: '## ', needNewline: 'both' },
  right: { action: 'list', markdown: '- ', needNewline: 'before' },
  'up-left': { action: 'quote', markdown: '> ', needNewline: 'before' },
  'up-right': { action: 'todo', markdown: '- [ ] ', needNewline: 'before' },
  'down-left': { action: 'bold', markdown: '**', needNewline: 'none' },
  'down-right': { action: 'bold', markdown: '**', needNewline: 'none' },
};

/**
 * 计算两点之间的距离
 */
export const calculateDistance = (x1: number, y1: number, x2: number, y2: number): number => {
  return Math.sqrt(Math.pow(x2 - x1, 2) + Math.pow(y2 - y1, 2));
};

/**
 * 计算两点之间的角度（弧度制）
 */
export const calculateAngle = (x1: number, y1: number, x2: number, y2: number): number => {
  return Math.atan2(y2 - y1, x2 - x1);
};

/**
 * 弧度转角度
 */
export const radiansToDegrees = (radians: number): number => {
  return (radians * 180) / Math.PI;
};
