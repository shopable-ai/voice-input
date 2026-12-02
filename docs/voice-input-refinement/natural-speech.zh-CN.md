# ASCEND 普通话与英语自然技术对话补样

2026-12-02。HKUST CAiRE 的 ASCEND 在香港采集双人多轮普通话与英语对话。采集者给出话题和开场提示，发言由参与者即兴组织。固定版本的 12,314 条记录有五个主题：persona、education、philosophy、sports、technology。technology 有 3,148 条，其中 1,005 条标为 mixed，官方 test 有 129 条。论文也指出该主题经常谈到智能手机，因此按技术内容人工筛选转写窗口。来源和署名为 Holy Lovenia 等，ASCEND，CC BY-SA 4.0。[作者论文](https://arxiv.org/abs/2112.06223) · [固定版本语料卡](https://huggingface.co/datasets/CAiRE/ASCEND/blob/737e9800ae31be9932ba8464c80366559bd28424/README.md) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)

补样固定为官方 test 中同一说话人（session 4，speaker 17）的七个原始切段，共 24.46 秒、783,028 字节。对话讨论 R 语言、数据清洗、模型优化及预测，属于技术课业场景。选择含明确句内切换且转写无 [UNK] 的七段；从相邻原句确认话题，保留原始切段和标注。另一段围绕 Python 缩进与库的双人交流位于官方 train（06168–06175），未进入这批 test 补样。七段源自同一对话窗口，只提供一个说话人和一个场景的独立录音证据。正式验收仍需要分离的说话人、录音场景与技术任务，尤其是工作中的调试、多段开发口述、路径及标识符。

[清单](natural-speech-ascend.json) 保留公开行号、原始文件名、技术词、逐条 SHA-256 和原样人工参考。[原始 ASR](natural-speech-ascend-asr.jsonl) 含同一批参考及派生转写。两文件中的 ASCEND 数据按 CC BY-SA 4.0 归属原作者。改动为筛选、附加技术词标签及 ASR 解码。提交内容仅包含元数据、参考、转写和复跑说明。七个公开 WAV 已从 Hugging Face 行接口下载，签名链接的路径包含固定修订。逐一比对固定 Parquet 分片第 11 个行组（从 0 计）的原始音频字节，七条完全一致。可用行索引和哈希重取单条；行接口换版时，从固定分片取相同的行组与 ID，再离线验哈希。清单中的分片 SHA-256 来自上游 LFS 对象指针。 [公开行接口](https://datasets-server.huggingface.co/rows?dataset=CAiRE%2FASCEND&config=main&split=test&offset=1124&length=17) · [固定分片](https://huggingface.co/datasets/CAiRE/ASCEND/blob/737e9800ae31be9932ba8464c80366559bd28424/main/test-00000-of-00001.parquet)

## TALCS 权利和其他来源

- **TALCS** 的论文描述 587 小时中英混合课堂语音，称可按宽松许可下载，并指向好未来的数据入口。好未来公开的数据集授权条款只许可内部研究，禁止商业用途，也禁止复制、分发、修改、公开或基于语料派生数据集。公开补样仍需数据方提供明确适用于 TALCS 版本的许可，覆盖样本、转写及其派生数据的再发布。课堂内容也需逐段证明相关性。 [数据集论文](https://arxiv.org/abs/2206.13135) · [好未来数据入口](https://ai.100tal.com/dataset) · [好未来授权协议](https://ai.100tal.com/dataset-auth)
- **CS-Dialogue** 有自然技术交流，公开索引中的 ZH-CN_U0002_S0_417–429 涉及红外光谱与预测算法。固定卡片列 CC BY-NC-SA 4.0，并载有学术用途、禁止向第三方分发数据、衍生数据取得书面许可才可向组外分发的条款。将技术窗口作为公开补样需要数据方书面澄清所授权限和可公开获取的音频条目。 [固定版本条款](https://huggingface.co/datasets/BAAI/CS-Dialogue/blob/43a8787bd5629fbeea2ea7341adc87125f0d5a1e/README.md) · [公开转写索引](https://huggingface.co/datasets/BAAI/CS-Dialogue/blob/43a8787bd5629fbeea2ea7341adc87125f0d5a1e/data/index/short_wav/train/text)
- **COSCUP 2013 Open Data 座谈** 有 CC BY-SA 3.0 台湾许可的完整可下载录影；主持笔记记录 API 标准化讨论。要成为第二个自然技术场景，还需人工听核时间戳、同段普通话和英语切换及参考转写。本轮只核对录影与主题来源。 [录影及许可](https://archive.org/details/COSCUP2013OpenDataEnAta) · [主持笔记](https://pofeng.github.io/blog/2013/08/03/memo-of-open-data-session-in-coscup-2013/)

## 重取音频与离线 ASR

在包含本文和清单的工作树根目录执行。若使用预置 WAV，则把 WAV 放在同一临时目录，给准备命令加 --verify-local。脚本会在生成 selected.json 前核对全部体积和 SHA-256。ASR 使用 shopme 已配好的流式 Paraformer v2.0.4 和一个独立的后台 CPU 进程。检查现有服务的健康、监听进程与活动连接，平时由共享调度方分配独占时段。[准备脚本](natural-speech-prepare.py) · [现有离线回放](offline_cmn.py)

~~~sh
set -e
export PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin
sample_dir=$(mktemp -d /private/tmp/voice-input-natural-speech.XXXXXX)
refinement_dir="$PWD/docs/voice-input-refinement"
python3 "$refinement_dir/natural-speech-prepare.py" "$sample_dir"

asr_root="$HOME/Documents/Codex/gamejoypad-asr-streaming"
asr_python="$HOME/Documents/Codex/gamejoypad-asr/.venv/bin/python"
weights="$asr_root/models/paraformer-online-v2.0.4"
live_pid=$(lsof -nP -tiTCP:18767 -sTCP:LISTEN | sort -u)
check_live() {
  test -n "$live_pid" || return 1
  test "$(lsof -nP -tiTCP:18767 -sTCP:LISTEN | sort -u)" = "$live_pid" || return 1
  curl --noproxy '*' -fsS --max-time 2 http://127.0.0.1:18767/health |
    "$asr_python" -c 'import json,sys; h=json.load(sys.stdin); assert h==dict(status="ok",mode="online",model="paraformer-zh-streaming",model_revision="v2.0.4")' || return 1
  if lsof -nP -a -p "$live_pid" -iTCP -sTCP:ESTABLISHED; then return 1; fi
}

check_live
result=0
PYTHONDONTWRITEBYTECODE=1 HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 \
  OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 \
  nice -n 15 taskpolicy -b "$asr_python" "$refinement_dir/offline_cmn.py" \
  "$sample_dir" "$asr_root/streaming_server.py" "$weights" "$live_pid" \
  > "$sample_dir/asr.jsonl" 2> "$sample_dir/asr.stderr" || result=$?
check_live
test "$result" -eq 0
~~~

2026-12-02 17:30:30–17:31:11（UTC+8）在 shopme 完成；原服务 PID 28680，前后均返回健康且无已建立连接，回放脚本也在每条解码前重复健康和连接检查。FunASR 1.4.29，600 ms 流式块。离线进程总用时 41 秒，七条均有非空输出，逐条解码耗时中位数 2.72 秒。单线程离线数据用于识别质量分析，在线终稿延迟及共存性能须使用各自的实验数据。原进程输出在 shopme 的 /private/tmp/voice-input-natural-speech.nrBqbr/asr.jsonl。

| 校验项 | SHA-256 |
| --- | --- |
| 已部署 streaming_server.py，与此工作树源码一致 | 2dd8bb20dac6ffd5d541644187bfc852cd3be10d88526df44c84744acc85f1ab |
| 本地 Paraformer model.pt | 4fdfb48ed4471777c9a511e96a2acae17f77cac9d709cc756634622769192a64 |
| 已记录原始 ASR JSONL | 1df7d2e4b208ba206a3a82932109d0c112452728c99d46c7c626fc4eaa626a80 |

## 冻结四路径结果

严格 CER 为 **31 / 151 = 20.53%**。按上游转写逐字计算插入、删除和替换，保留空格、标点和大小写。七条原始 ASR 均未达到逐字一致。原文、词典、手动、模型四条路径的结果均与各自的原始 ASR 逐字相同，严格术语一致数各 **3 / 8**，模型调用和手动建议均为 **0**。严格术语要求英文词界及大小写一致；词表仅用于离线打分。

以下命令使用同一个冻结策略重跑和复核。运行重放前先确认本机试验时段。[冻结运行器](holdout-speech.cjs) · [四路径输出](holdout-speech-shopme.jsonl)

~~~sh
node docs/voice-input-refinement/holdout-speech.cjs --run "$sample_dir/asr.jsonl" \
  > "$sample_dir/paths.jsonl"
node docs/voice-input-refinement/holdout-speech.cjs --verify \
  docs/voice-input-refinement/holdout-speech-shopme.jsonl
~~~

四路径输出沿用 CC BY-SA 4.0，署名 Holy Lovenia 等（ASCEND）。附加内容是 ASR 派生文本在冻结策略中的预览、校验和时延。
