/**
 * 文本处理工具函数
 */

/**
 * 去除重复的连续空格
 */
export const removeExtraSpaces = (text: string): string => {
  return text.replace(/\s+/g, ' ');
};

/**
 * 修复标点符号
 */
export const fixPunctuation = (text: string): string => {
  // 中文标点后面不需要空格
  let fixed = text.replace(/([,。!?;:])(\s+)/g, '$1');
  // 英文标点后面需要空格
  fixed = fixed.replace(/([,!?;:])([a-zA-Z])/g, '$1 $2');
  return fixed;
};

/**
 * 删除最后一个字符
 */
export const deleteLastChar = (text: string): string => {
  if (text.length === 0) {
    return text;
  }
  return text.slice(0, -1);
};

/**
 * 删除最后一行
 */
export const deleteLastLine = (text: string): string => {
  const lines = text.split('\n');
  if (lines.length <= 1) {
    return '';
  }
  lines.pop();
  return lines.join('\n');
};

/**
 * 转义特殊字符（用于 JavaScript 字符串）
 */
export const escapeJS = (text: string): string => {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t');
};
