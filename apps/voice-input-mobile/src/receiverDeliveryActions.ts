import {awaitsReceiverReceipt,isAppliedReceipt,sameReceiverTarget, type Delivery, type DeliveryAction, type ReceiverPreview, type ReceiverTarget, type UndoResult} from './receiverDelivery';

export type ReceiverDeliverySnapshot = {entry: Delivery | null; segment: ReceiverPreview | null};
export const PANEL_WRITTEN = '已写入面板文稿';
export const OPEN_FOCUSED_INPUT_INSTRUCTION = '在 Mac 上聚焦要写入的可编辑输入框，然后按 ⌃⇧V。';
export const RECEIVER_ACCESSIBILITY_PERMISSION = '请在 Mac 的「隐私与安全性 → 辅助功能」中授权接收器。';
export const RECEIVER_NOT_READY = '电脑暂时无法接收输入。请检查电脑上的接收状态。';
export const RECEIVER_IDENTITY_REQUIRED = '电脑身份或配对凭据已失效，请在原电脑检查并重新配对。';
export const RECEIVER_OFFLINE = '无法连接已配对电脑。请确认接收器正在运行且手机与电脑连接同一局域网，再刷新状态。';
const CHANGED_INVOCATION = 'Mac 已开启另一轮语音输入。已保留原文。';

export function directCaptureStatus(reason?: string): string {
  switch (reason) {
    case 'focus-required': case 'unbound': case 'NO_EDITABLE_FOCUS':
      return '请在 Mac 上聚焦要写入的可编辑输入框。';
    case 'unavailable':
      return 'Mac 无法写入这个位置。请聚焦受支持的可编辑输入框。密码框和只读内容无法接收。';
    case 'unsafe-focused-target': case 'UNSAFE_FOCUSED_TARGET':
      return '电脑接收器当前无法安全直写。可选择「本地文稿」录音，再手动粘贴到电脑。';
    case 'permission-required': case 'ACCESSIBILITY_PERMISSION':
      return RECEIVER_ACCESSIBILITY_PERMISSION;
    case 'paused': case 'receiver-paused': case 'RECEIVER_PAUSED':
    case 'upgrade-required':
      return '请更新电脑上的语音输入接收器。';
    case 'authorization-revoked': case 'identity-mismatch': case 'tls-certificate-invalid': case 'vault-unavailable':
      return RECEIVER_IDENTITY_REQUIRED;
    case 'receiver-not-ready':
      return RECEIVER_NOT_READY;
    default:
      return RECEIVER_OFFLINE;
  }
}

export function focusedUndoStatus(result: UndoResult): string {
  if (result.status === 'undone') return '已撤销电脑上的上一句';
  if (result.status === 'pending') return '撤销结果待查。再次使用「撤销上一句」可查询原操作。';
  if (result.status === 'unavailable') return result.reason === 'voice-result-pending'
    ? '上一句的写入结果待查，请先查询原投递。' : '没有可撤销的电脑语音写入。';
  switch (result.reason) {
    case 'RECEIVER_PAUSED': case 'ACCESSIBILITY_PERMISSION': case 'UNSAFE_FOCUSED_TARGET': return directCaptureStatus(result.reason);
    case 'FOCUS_CHANGED': case 'NO_EDITABLE_FOCUS': return '请在 Mac 上回到上一句写入的原输入框。';
    default: return '无法验证上一句的原输入框和写入范围。';
  }
}

export function focusedNewlineStatus(entry: Delivery): string {
  if (!entry.receipt || awaitsReceiverReceipt(entry)) {
    return '换行结果待查。再次使用「换行」可查询原操作。';
  }
  const reason = entry.receipt.reason;
  if (entry.receipt.state === 'NOT_APPLIED' && (reason === 'NEWLINE_UNSUPPORTED' || reason === 'MULTILINE_REQUIRED')) {
    return '换行需要多行输入框。';
  }
  return receiverDeliveryStatus({entry, segment: null}, false, false);
}

export function directReceiverSendBlock(direct: boolean, receiverDirect: boolean, ready: boolean,
  checking: boolean, reason?: string): string | undefined {
  if (checking) return '正在检查连接…';
  if (direct !== receiverDirect) return '电脑的接收方式已变化，原文已保留。';
  if (!ready) return reason || RECEIVER_NOT_READY;
}

export function receiverActionNeedsTarget(action: DeliveryAction, entry: Delivery | null): boolean {
  return action !== 'query' && !(action === 'retry' && entry?.wire.invocationId && entry.receipt?.state === 'APPLIED');
}

export function receiverTargetLabel(target: ReceiverTarget, t: (value: string) => string): string {
  return target.kind === 'opendesk-panel' ? t('OpenDesk · 面板文稿') : target.label;
}

export function receiverDraftReviewBlock(shown: ReceiverTarget | undefined, sampled: ReceiverTarget): string | undefined {
  if (shown?.invocationId && !sameReceiverTarget(shown, sampled)) return CHANGED_INVOCATION;
}

export function receiverSendBlock(frozen: ReceiverTarget | undefined, current: ReceiverTarget | undefined,
  ready: boolean, checking = false, reason?: string, allowLegacyTarget = false): string | undefined {
  if (allowLegacyTarget && !frozen && !current) {
    return checking ? '正在检查目标…' : ready ? undefined : reason || '原接收目标暂不可写入。';
  }
  if (!frozen) return '未记录原接收目标。请重新核对文稿。';
  if (checking) return '正在检查目标…';
  if (frozen.directFocusedInput && (!current || !sameReceiverTarget(frozen, current))) {
    return 'Mac 的原输入框、内容或选区已变化。原文已保留，请重新核对后发送。';
  }
  if (current && !sameReceiverTarget(frozen, current)) return frozen.invocationId
    ? CHANGED_INVOCATION : '接收目标已更换。原投递仍绑定原目标。';
  if (frozen.invocationId && !current && reason === OPEN_FOCUSED_INPUT_INSTRUCTION) {
    return 'Mac 上的原调用已结束。原文已保留，可复制后重新打开。';
  }
  if (!current || !ready) return reason || '原接收目标暂不可写入。';
}

export function canRecoverDeliveryText(entry: Delivery | null): boolean {
  // A lost or failed lookup can leave an old receipt on a BLOCKED row.
  return entry?.status === 'ACKED' && entry.purpose !== 'newline' && entry.wire.kind !== 'newline' &&
    entry.receipt?.state === 'NOT_APPLIED' && entry.receipt.applyStatus === 'REJECTED';
}

export function receiverDeliveryActions({entry, segment}: ReceiverDeliverySnapshot): readonly DeliveryAction[] {
  if (entry?.receipt?.copyOnly === true) return [];
  if ((entry?.directFocusedInput || entry?.target?.kind === 'opendesk-panel') && canRecoverDeliveryText(entry)) return [];
  if (entry?.directFocusedInput) return entry.status === 'DISPATCHING' ||
    (entry.receipt && ['CANCELLED', 'UNDONE'].includes(entry.receipt.state)) ? [] : ['query'];
  switch (entry?.status) {
    case undefined: return segment ? ['send'] : [];
    case 'PENDING': return ['send'];
    case 'DISPATCHING': return [];
    case 'UNCONFIRMED': return entry.receipt || entry.target?.kind === 'opendesk-panel' ? ['query'] : ['query', 'retry'];
    case 'BLOCKED': return ['query'];
    case 'ACKED':
      if (entry.target?.kind !== 'opendesk-panel' && !receiverActionNeedsTarget('retry', entry)) return ['query', 'retry'];
      return entry.receipt && ['RECEIVED', 'APPLIED', 'NOT_APPLIED'].includes(entry.receipt.state) ? ['query'] : [];
  }
}

export function receiverDeliveryStatus({entry, segment}: ReceiverDeliverySnapshot, busy: boolean, pairingUnavailable: boolean,
  sendBlock?: string, targetProofRequired = false): string {
  if (busy || entry?.status === 'DISPATCHING') return '正在向电脑发送或查询…';
  if (pairingUnavailable && (!entry || entry.status !== 'ACKED' || awaitsReceiverReceipt(entry))) {
    return entry ? '原配对已失效，已保留原投递。' : '原配对不可用。请检查电脑连接。';
  }
  if (entry?.panelChanged && !entry.receipt) return '电脑接收面板已更换。结果待查，请查询原投递。';
  if (entry?.status === 'PENDING') return entry.directFocusedInput ? '电脑结果待查，已保留原投递。' : sendBlock || '待发，已保存在本机。';
  if (entry?.receipt?.state === 'APPLYING') return '电脑正在写入…';
  if (entry?.status === 'UNCONFIRMED' || entry?.status === 'BLOCKED') return '电脑结果待查，已保留原投递。';
  switch (entry?.receipt?.state) {
    case 'APPLIED':
      if (entry.directFocusedInput) return isAppliedReceipt(entry.receipt)
        ? entry.purpose === 'newline' ? '已在电脑输入框换行' : '已写入电脑输入框' : '电脑结果待查，已保留原投递。';
      if (entry.target?.kind === 'opendesk-panel') return isAppliedReceipt(entry.receipt)
        ? PANEL_WRITTEN : '电脑结果待查，已保留原投递。';
      return entry.target ? '已写入原接收目标' : targetProofRequired ? '电脑报告曾写入，原接收目标不可核验。' : '已应用到电脑文稿';
    case 'RECEIVED': return entry.receipt.copyOnly === true ? '电脑已接收，仅供复制。' : targetProofRequired ? '电脑已接收，等待确认写入。' : '电脑已接收，等待应用证明。';
    case 'CANCELLED': return '电脑已取消写入';
    case 'UNDONE': return '电脑已撤销写入';
    case 'NOT_APPLIED':
      if (entry.directFocusedInput) {
        switch (entry.receipt.reason) {
          case 'NO_EDITABLE_FOCUS': return 'Mac 没有可写入的输入框。原文已保留。';
          case 'FOCUS_CHANGED': return 'Mac 的原输入框、内容或选区已变化。原文已保留。';
          case 'ACCESSIBILITY_PERMISSION': return 'Mac 接收器需要辅助功能权限。原文已保留。';
          case 'RECEIVER_PAUSED': return '电脑已暂停接收。原文已保留。';
          case 'NEWLINE_UNSUPPORTED': case 'MULTILINE_REQUIRED': return '当前输入框不支持换行。请聚焦多行文本框。';
          case 'SELECTION_NOT_COLLAPSED': return '请在电脑上放置光标后再换行。';
          case 'UNSUPPORTED_TEXT': return entry.purpose === 'newline' ? '当前电脑输入框不支持换行。' : '当前电脑输入框不支持这段文字。原文已保留。';
        }
      }
      return targetProofRequired ? '接收目标未写入，已保留原文。' : '电脑未应用，已保留原文。';
    case 'UNKNOWN': return entry.directFocusedInput ? '电脑结果待查，已保留原投递。' : '';
    default: return segment ? sendBlock || (segment.purpose === 'draft' ? '请核对当前文稿后发送' : '请核对本段后发送') : '';
  }
}
