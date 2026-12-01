import { Direction, DirectionConfig } from '../types/direction';
import { DIRECTION_MAP } from './direction';

/**
 * 获取换行符
 */
export const getNewline = (): string => {
  return '\n\n';
};

/**
 * 处理文本：去除多余空格
 */
export const processText = (text: string): string => {
  return text.trim().replace(/\s+/g, ' ');
};

/**
 * 根据方向和距离生成 Markdown 内容
 */
export const generateMarkdownContent = (
  direction: Direction,
  distance: number,
  text: string,
  currentContent: string,
): string => {
  if (!direction || !text) {
    return '';
  }

  const normalizedDistance = distance > 1 ? distance / 100 : distance;
  let config: DirectionConfig = DIRECTION_MAP[direction];

  // 特殊处理：删除操作
  if (direction === 'up') {
    return handleDeleteOperation(normalizedDistance, currentContent, text);
  }

  // 特殊处理：换行操作
  if (direction === 'down') {
    return getNewline();
  }

  // 长距离操作调整
  if (normalizedDistance > 0.7) {
    if (direction === 'left') {
      config = { action: 'h1', markdown: '# ', needNewline: 'both' };
    } else if (direction === 'right') {
      config = { action: 'h4', markdown: '#### ', needNewline: 'both' };
    }
  }

  return buildMarkdownContent(config, text, currentContent);
};

/**
 * 处理删除操作
 */
const handleDeleteOperation = (
  distance: number,
  currentContent: string,
  realtimeText: string,
): string => {
  // 如果有识别文本，返回空字符串表示取消输入
  if (realtimeText) {
    return '';
  }

  // 删除编辑器内容
  if (distance > 0.7) {
    // 长距离：清空全部
    return 'CLEAR_ALL';
  } else if (distance > 0.3) {
    // 中距离：删除最后一行
    return 'DELETE_LINE';
  } else {
    // 短距离：删除最后一个字
    return 'DELETE_CHAR';
  }
};

/**
 * 构建 Markdown 内容
 */
const buildMarkdownContent = (
  config: DirectionConfig,
  text: string,
  currentContent: string,
): string => {
  let content = '';
  const processedText = processText(text);

  // 前换行
  if (config.needNewline === 'both' || config.needNewline === 'before') {
    const isAtLineStart =
      currentContent.endsWith('\n\n') ||
      currentContent.endsWith('\r\n\r\n') ||
      currentContent === '';
    if (!isAtLineStart) {
      content += getNewline();
    }
  }

  // Markdown 标记
  content += config.markdown;

  // 文本内容
  content += processedText;

  // 后换行
  if (config.needNewline === 'both' || config.needNewline === 'after') {
    content += getNewline();
  }

  // 特殊处理：加粗需要闭合
  if (config.action === 'bold') {
    content += '**';
  }

  return content;
};

/**
 * 检查是否需要前置换行
 */
export const needsLeadingNewline = (currentContent: string): boolean => {
  if (!currentContent) {
    return false;
  }
  return !currentContent.endsWith('\n\n') && !currentContent.endsWith('\r\n\r\n');
};
