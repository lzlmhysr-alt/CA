// Rich initial sample dataset so users immediately experience Heatmap, Charts, Knowledge Graph,
// LaTeX Notes, Paper Relations, and Built-in PDF Highlighter on first launch.
import { daysAgoStr } from './utils.js';

export function createSeedState() {
  const collections = [
    { id: 'col_llm', name: 'LLM 核心架构', color: '#2563eb', icon: 'cpu' },
    { id: 'col_eff', name: '推理加速与微调', color: '#059669', icon: 'zap' },
    { id: 'col_reason', name: '推理与 Agent', color: '#7c3aed', icon: 'sparkles' },
    { id: 'col_vision', name: '经典视觉基石', color: '#d97706', icon: 'layers' },
  ];

  const papers = [
    {
      id: 'paper_transformer',
      title: 'Attention Is All You Need',
      authors: ['Ashish Vaswani', 'Noam Shazeer', 'Niki Parmar', 'Jakob Uszkoreit', 'Llion Jones', 'Aidan N. Gomez', 'Łukasz Kaiser', 'Illia Polosukhin'],
      year: 2017,
      venue: 'NeurIPS 2017',
      arxivId: '1706.03762',
      doi: '10.48550/arXiv.1706.03762',
      url: 'https://arxiv.org/abs/1706.03762',
      codeUrl: 'https://github.com/tensorflow/tensor2tensor',
      status: 'completed',
      rating: 5,
      difficulty: 'medium',
      collectionId: 'col_llm',
      tags: ['Transformer', 'Self-Attention', '经典必读', 'NLP'],
      tldr: '彻底抛弃 RNN/CNN，仅靠多头自注意力机制构建序列建模架构，开启现代大语言模型时代。',
      abstract: 'The dominant sequence transduction models are based on complex recurrent or convolutional neural networks that include an encoder and a decoder. We propose a new simple network architecture, the Transformer, based solely on attention mechanisms, dispensing with recurrence and convolutions entirely.',
      totalPages: 3,
      currentPage: 3,
      hasPdf: true,
      isSamplePdf: true,
      readCount: 3,
      addedAt: daysAgoStr(45),
      startedAt: daysAgoStr(45),
      completedAt: daysAgoStr(42),
      updatedAt: new Date(Date.now() - 86400000 * 2).toISOString(),
      rereadLogs: [
        { id: 'rr_1', date: daysAgoStr(42), mode: 'completed', minutes: 65, note: '一刷：完整推了一遍 Scaled Dot-Product Attention 缩放因子的方差证明。' },
        { id: 'rr_2', date: daysAgoStr(14), mode: 'reread', minutes: 35, note: '二刷：重点回看 Multi-Head 的投影矩阵维度与 Pre-LN vs Post-LN 差异。' },
      ],
      notes: `## 🎯 研究背景与痛点
- 传统 RNN/LSTM 存在**顺序计算瓶颈**，难以在长序列上并行训练；长距离依赖的路径长度为 $O(n)$。
- ==Transformer 将任意两个位置之间的最大路径长度缩短到 $O(1)$，实现了高度并行化。==

## 💡 核心机制：Scaled Dot-Product Attention
$$
\\text{Attention}(Q, K, V) = \\text{softmax}\\left(\\frac{QK^T}{\\sqrt{d_k}}\\right)V
$$

为什么要除以 $\\sqrt{d_k}$？
当 $q, k \\sim \\mathcal{N}(0, 1)$ 时，点积 $q \\cdot k$ 的方差为 $d_k$。如果不缩放，维度大时 softmax 会落入梯度极小的饱和区。

### Multi-Head Attention
$$
\\text{MultiHead}(Q,K,V) = \\text{Concat}(\\text{head}_1, \\dots, \\text{head}_h)W^O
$$

## 🔍 局限性与后续演进
- ==[pink]显存与计算复杂度==：自注意力矩阵大小为 $O(N^2)$，成为长上下文瓶颈（后续由 FlashAttention 与稀疏注意力大幅优化）。
- ==[purple]启发==：正弦位置编码在长度外推上有局限，现代 LLM 普遍演进为 RoPE。`,
    },
    {
      id: 'paper_flashattn',
      title: 'FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness',
      authors: ['Tri Dao', 'Daniel Y. Fu', 'Stefano Ermon', 'Atri Rudra', 'Christopher Ré'],
      year: 2022,
      venue: 'NeurIPS 2022',
      arxivId: '2205.14135',
      doi: '10.48550/arXiv.2205.14135',
      url: 'https://arxiv.org/abs/2205.14135',
      codeUrl: 'https://github.com/Dao-AILab/flash-attention',
      status: 'completed',
      rating: 5,
      difficulty: 'hard',
      collectionId: 'col_eff',
      tags: ['FlashAttention', 'IO-Aware', 'SOTA', '长上下文', '已复现'],
      tldr: '通过分块（Tiling）+ 在线 Softmax 避免将 N×N 注意力矩阵写入 HBM，实现零近似误差的加速与 O(N) 显存。',
      abstract: 'Transformers are slow and memory-hungry on long sequences, since the time and memory complexity of self-attention are quadratic in sequence length. We argue that a missing principle is making attention algorithms IO-aware—accounting for reads and writes between levels of GPU memory.',
      totalPages: 16,
      currentPage: 16,
      hasPdf: false,
      readCount: 2,
      addedAt: daysAgoStr(24),
      startedAt: daysAgoStr(24),
      completedAt: daysAgoStr(20),
      updatedAt: new Date(Date.now() - 86400000 * 4).toISOString(),
      rereadLogs: [
        { id: 'rr_fa1', date: daysAgoStr(20), mode: 'completed', minutes: 90, note: '精读 Algorithm 1 & Online Softmax 重缩放推导。' },
      ],
      notes: `## 🎯 核心洞察：IO 感知（IO-Awareness）
- GPU 瓶颈往往不是 FLOPs，而是 **HBM（高带宽显存）与片上 SRAM 之间的读写带宽**。
- ==[green]核心做法==：用 Tiling 将 $Q, K, V$ 切块加载到 SRAM 内一次性算出输出，中间不落盘 $N \\times N$ 矩阵。

## 📐 Online Softmax 更新公式
对于新块 $x^{(2)}$，维护全局最大值 $m$ 和归一化分母 $\\ell$：
$$
m^{\\text{new}} = \\max(m, m(x^{(2)})), \\quad \\ell^{\\text{new}} = e^{m - m^{\\text{new}}}\\ell + e^{m(x^{(2)}) - m^{\\text{new}}}\\ell(x^{(2)})
$$

## 📊 关键结论
- HBM 读写复杂度从 $\\Theta(N^2)$ 降至 $\\Theta(N^2 d^2 M^{-1})$。
- 反向传播不存注意力矩阵，而是用前向存下的 $(m, \\ell)$ 在 SRAM 里**重计算**，显著省显存。`,
    },
    {
      id: 'paper_lora',
      title: 'LoRA: Low-Rank Adaptation of Large Language Models',
      authors: ['Edward J. Hu', 'Yelong Shen', 'Phillip Wallis', 'Zeyuan Allen-Zhu', 'Yuanzhi Li', 'Shean Wang', 'Lu Wang', 'Weizhu Chen'],
      year: 2021,
      venue: 'ICLR 2022',
      arxivId: '2106.09685',
      doi: '10.48550/arXiv.2106.09685',
      url: 'https://arxiv.org/abs/2106.09685',
      codeUrl: 'https://github.com/microsoft/LoRA',
      status: 'completed',
      rating: 5,
      difficulty: 'easy',
      collectionId: 'col_eff',
      tags: ['PEFT', '微调', 'LLM', 'Baseline'],
      tldr: '冻结预训练权重，仅在注意力投影层旁路注入低秩分解矩阵 BA，大幅降低微调显存且推理零额外延迟。',
      abstract: 'We propose Low-Rank Adaptation, or LoRA, which freezes the pre-trained model weights and injects trainable rank decomposition matrices into each layer of the Transformer architecture, greatly reducing the number of trainable parameters for downstream tasks.',
      totalPages: 13,
      currentPage: 13,
      hasPdf: false,
      readCount: 1,
      addedAt: daysAgoStr(16),
      startedAt: daysAgoStr(16),
      completedAt: daysAgoStr(13),
      updatedAt: new Date(Date.now() - 86400000 * 6).toISOString(),
      rereadLogs: [
        { id: 'rr_lora1', date: daysAgoStr(13), mode: 'completed', minutes: 45, note: '非常优雅简洁的一篇工作，实验消融非常扎实。' },
      ],
      notes: `## 💡 核心公式
$$
h = W_0 x + \\Delta W x = W_0 x + \\frac{\\alpha}{r} B A x
$$
- 其中 $A \\sim \\mathcal{N}(0, \\sigma^2)$，$B = 0$，保证训练初始 $\\Delta W = 0$。
- ==[green]最大工程优势==：部署时直接合并权重 $W = W_0 + \\frac{\\alpha}{r}BA$，**推理延迟为 0**！
- 实验表明同时微调 $W_q, W_v$（哪怕 rank $r=4$ 或 $8$）就能逼近全量微调效果。`,
    },
    {
      id: 'paper_cot',
      title: 'Chain-of-Thought Prompting Elicits Reasoning in Large Language Models',
      authors: ['Jason Wei', 'Xuezhi Wang', 'Dale Schuurmans', 'Maarten Bosma', 'Brian Ichter', 'Fei Xia', 'Ed Chi', 'Quoc Le', 'Denny Zhou'],
      year: 2022,
      venue: 'NeurIPS 2022',
      arxivId: '2201.11903',
      doi: '10.48550/arXiv.2201.11903',
      url: 'https://arxiv.org/abs/2201.11903',
      codeUrl: '',
      status: 'skimmed',
      rating: 4,
      difficulty: 'easy',
      collectionId: 'col_reason',
      tags: ['Reasoning', 'Prompting', 'LLM', '涌现能力'],
      tldr: '在 Few-shot 提示中加入中间推理步骤，可显著激发百亿参数以上大模型的算术与符号推理能力。',
      abstract: 'We explore how generating a chain of thought—a series of intermediate reasoning steps—significantly improves the ability of large language models to perform complex reasoning.',
      totalPages: 14,
      currentPage: 10,
      hasPdf: false,
      readCount: 1,
      addedAt: daysAgoStr(9),
      startedAt: daysAgoStr(9),
      completedAt: daysAgoStr(7),
      updatedAt: new Date(Date.now() - 86400000 * 3).toISOString(),
      rereadLogs: [
        { id: 'rr_cot1', date: daysAgoStr(7), mode: 'skimmed', minutes: 30, note: '泛读完成，重点看了 GSM8K 随模型规模的涌现曲线。' },
      ],
      notes: `## 📌 核心观察
- CoT 是一种**规模涌现能力**：在小模型（<10B）上反而可能带来负面影响，超过 ~100B 后 GSM8K 准确率大幅跃升。
- ==为后续 ReAct、Tree-of-Thoughts 以及 o1/R1 类的测试时推理扩展（Test-Time Compute）奠定了思想基础。==`,
    },
    {
      id: 'paper_deepseek_r1',
      title: 'DeepSeek-R1: Incentivizing Reasoning Capability in LLMs via Reinforcement Learning',
      authors: ['DeepSeek-AI', 'Daya Guo', 'Dejian Yang', 'Haowei Zhang', 'Junxiao Song'],
      year: 2025,
      venue: 'arXiv 2025',
      arxivId: '2501.12948',
      doi: '10.48550/arXiv.2501.12948',
      url: 'https://arxiv.org/abs/2501.12948',
      codeUrl: 'https://github.com/deepseek-ai/DeepSeek-R1',
      status: 'reading',
      rating: 5,
      difficulty: 'medium',
      collectionId: 'col_reason',
      tags: ['RL', 'Reasoning', 'GRPO', 'SOTA'],
      tldr: '展示纯强化学习（GRPO）即可自发涌现长思维链、反思与验证行为，并开源可蒸馏的高质量推理模型。',
      abstract: 'We introduce our first-generation reasoning models, DeepSeek-R1-Zero and DeepSeek-R1. DeepSeek-R1-Zero, a model trained via large-scale reinforcement learning without supervised fine-tuning as a preliminary step, demonstrates remarkable reasoning capabilities.',
      totalPages: 22,
      currentPage: 12,
      hasPdf: false,
      readCount: 1,
      addedAt: daysAgoStr(3),
      startedAt: daysAgoStr(2),
      completedAt: '',
      updatedAt: new Date(Date.now() - 3600000 * 5).toISOString(),
      rereadLogs: [],
      notes: `## 📖 精读进度记录
- 目前读到第 12 页：Cold-start SFT + 两阶段 RL（GRPO）的设计很清晰。
- ==[blue]重点关注==：规则奖励（Accuracy + Format Reward）避免了 Neural Reward Model 的 Reward Hacking！`,
    },
    {
      id: 'paper_resnet',
      title: 'Deep Residual Learning for Image Recognition',
      authors: ['Kaiming He', 'Xiangyu Zhang', 'Shaoqing Ren', 'Jian Sun'],
      year: 2016,
      venue: 'CVPR 2016',
      arxivId: '1512.03385',
      doi: '10.1109/CVPR.2016.90',
      url: 'https://arxiv.org/abs/1512.03385',
      codeUrl: 'https://github.com/KaimingHe/deep-residual-networks',
      status: 'reread',
      rating: 5,
      difficulty: 'easy',
      collectionId: 'col_vision',
      tags: ['CV', '经典必读', 'ResNet'],
      tldr: '引入恒等捷径连接（Skip Connection）学习残差映射 F(x)=H(x)-x，彻底解决极深网络的退化问题。',
      abstract: 'Deeper neural networks are more difficult to train. We present a residual learning framework to ease the training of networks that are substantially deeper than those used previously.',
      totalPages: 12,
      currentPage: 12,
      hasPdf: false,
      readCount: 2,
      addedAt: daysAgoStr(65),
      startedAt: daysAgoStr(65),
      completedAt: daysAgoStr(60),
      updatedAt: new Date(Date.now() - 86400000 * 10).toISOString(),
      rereadLogs: [],
      notes: `## 💡 核心思想
学习残差函数 $\\mathcal{F}(x) := \\mathcal{H}(x) - x$ 比直接拟合 $\\mathcal{H}(x)$ 更容易优化。残差连接后来成为 Transformer 每个子层标配。`,
    },
    {
      id: 'paper_mamba',
      title: 'Mamba: Linear-Time Sequence Modeling with Selective State Spaces',
      authors: ['Albert Gu', 'Tri Dao'],
      year: 2023,
      venue: 'COLM 2024',
      arxivId: '2312.00752',
      doi: '10.48550/arXiv.2312.00752',
      url: 'https://arxiv.org/abs/2312.00752',
      codeUrl: 'https://github.com/state-spaces/mamba',
      status: 'to_read',
      rating: 0,
      difficulty: 'hard',
      collectionId: 'col_llm',
      tags: ['SSM', '长上下文', '线性复杂度'],
      tldr: '让状态空间模型参数依赖输入实现选择性记忆，结合硬件感知并行扫描实现线性复杂度序列建模。',
      abstract: 'Foundation models, now powering most of the exciting applications in deep learning, are almost universally based on the Transformer architecture and its core attention module. We propose a new class of selective state space models.',
      totalPages: 32,
      currentPage: 0,
      hasPdf: false,
      readCount: 0,
      addedAt: daysAgoStr(1),
      startedAt: '',
      completedAt: '',
      updatedAt: new Date(Date.now() - 3600000 * 12).toISOString(),
      rereadLogs: [],
      notes: '',
    },
  ];

  // Sample highlights on the built-in sample PDF (paper_transformer)
  const highlights = [
    {
      id: 'hl_demo_1',
      paperId: 'paper_transformer',
      pageNumber: 1,
      color: 'yellow',
      text: 'We propose a new simple network architecture, the Transformer, based solely on attention mechanisms, dispensing with recurrence and convolutions entirely.',
      note: '全文最核心的一句话宣言：彻底抛弃循环与卷积，纯注意力架构！',
      rects: [{ x: 9.8, y: 26.2, w: 74.5, h: 1.7 }, { x: 9.8, y: 28.1, w: 56.5, h: 1.7 }],
      createdAt: new Date(Date.now() - 86400000 * 5).toISOString(),
    },
    {
      id: 'hl_demo_2',
      paperId: 'paper_transformer',
      pageNumber: 2,
      color: 'green',
      text: 'We scale the dot products by 1 / sqrt(d_k) to prevent softmax gradients from vanishing when d_k is large.',
      note: '缩放因子非常关键，面试和推导必考。',
      rects: [{ x: 9.8, y: 25.2, w: 72.5, h: 1.7 }, { x: 9.8, y: 27.1, w: 18.0, h: 1.7 }],
      createdAt: new Date(Date.now() - 86400000 * 4).toISOString(),
    },
    {
      id: 'hl_demo_3',
      paperId: 'paper_transformer',
      pageNumber: 2,
      color: 'blue',
      text: 'On WMT 2014 English-to-German translation, Transformer (big) achieves 28.4 BLEU, outperforming previous best ensembles by over 2.0 BLEU while training in 3.5 days.',
      note: '当时直接刷新 SOTA 超过 2 个 BLEU 点，同时训练成本大幅降低。',
      rects: [{ x: 9.8, y: 45.9, w: 73.0, h: 1.7 }, { x: 9.8, y: 47.8, w: 72.0, h: 1.7 }],
      createdAt: new Date(Date.now() - 86400000 * 3).toISOString(),
    },
    {
      id: 'hl_demo_4',
      paperId: 'paper_transformer',
      pageNumber: 3,
      color: 'pink',
      text: 'Self-attention requires O(n^2 * d) operations and O(n^2) memory with respect to sequence length n, while reducing maximum path length between any two positions to O(1).',
      note: '这也直接催生了后面的 FlashAttention 和线性注意力研究。',
      rects: [{ x: 9.8, y: 19.3, w: 69.5, h: 1.7 }, { x: 9.8, y: 21.2, w: 75.0, h: 1.7 }],
      createdAt: new Date(Date.now() - 86400000 * 2).toISOString(),
    },
  ];

  // Sample paper relations (3.5 & 5.2 Knowledge Graph)
  const relations = [
    { id: 'rel_1', fromId: 'paper_flashattn', toId: 'paper_transformer', type: 'improves', note: '解决标准 Self-Attention 的 O(N²) HBM 访存瓶颈' },
    { id: 'rel_2', fromId: 'paper_lora', toId: 'paper_transformer', type: 'extends', note: '在 Transformer 注意力投影层注入低秩旁路微调' },
    { id: 'rel_3', fromId: 'paper_transformer', toId: 'paper_resnet', type: 'cites', note: '借鉴残差连接稳定深层网络梯度流' },
    { id: 'rel_4', fromId: 'paper_deepseek_r1', toId: 'paper_cot', type: 'extends', note: '从人工 CoT 提示升级为 RL 自发涌现长思维链' },
    { id: 'rel_5', fromId: 'paper_mamba', toId: 'paper_transformer', type: 'compares', note: '尝试以选择性 SSM 替代二次复杂度注意力' },
    { id: 'rel_6', fromId: 'paper_mamba', toId: 'paper_flashattn', type: 'related', note: '同属 Tri Dao 硬件感知（IO-Aware）算子优化脉络' },
  ];

  // Realistic reading logs across recent months so heatmap & streaks look alive
  const readingLogs = [
    { id: 'log_1',  date: daysAgoStr(0),  paperId: 'paper_deepseek_r1', minutes: 40, pages: 5, note: '读完 GRPO 章节' },
    { id: 'log_2',  date: daysAgoStr(1),  paperId: 'paper_deepseek_r1', minutes: 35, pages: 4, note: '开始精读 R1' },
    { id: 'log_3',  date: daysAgoStr(2),  paperId: 'paper_transformer', minutes: 25, pages: 3, note: '复习注意力推导与高亮' },
    { id: 'log_4',  date: daysAgoStr(3),  paperId: 'paper_cot',         minutes: 30, pages: 6, note: '整理涌现实验图' },
    { id: 'log_5',  date: daysAgoStr(4),  paperId: 'paper_flashattn',   minutes: 50, pages: 8, note: '核对 Online Softmax' },
    { id: 'log_6',  date: daysAgoStr(7),  paperId: 'paper_cot',         minutes: 35, pages: 4, note: '快速泛读' },
    { id: 'log_7',  date: daysAgoStr(10), paperId: 'paper_resnet',      minutes: 40, pages: 6, note: '重温残差块设计' },
    { id: 'log_8',  date: daysAgoStr(13), paperId: 'paper_lora',        minutes: 45, pages: 13, note: '精读完 LoRA' },
    { id: 'log_9',  date: daysAgoStr(14), paperId: 'paper_transformer', minutes: 35, pages: 3, note: '二刷笔记' },
    { id: 'log_10', date: daysAgoStr(20), paperId: 'paper_flashattn',   minutes: 90, pages: 16, note: '精读 FlashAttention' },
    { id: 'log_11', date: daysAgoStr(22), paperId: 'paper_flashattn',   minutes: 55, pages: 8, note: '细读硬件 SRAM 分块' },
    { id: 'log_12', date: daysAgoStr(31), paperId: 'paper_lora',        minutes: 30, pages: 5, note: '初读 LoRA 摘要与方法' },
    { id: 'log_13', date: daysAgoStr(42), paperId: 'paper_transformer', minutes: 65, pages: 10, note: '完成 Transformer 精读' },
    { id: 'log_14', date: daysAgoStr(44), paperId: 'paper_transformer', minutes: 45, pages: 5, note: '精读 Encoder/Decoder' },
    { id: 'log_15', date: daysAgoStr(60), paperId: 'paper_resnet',      minutes: 60, pages: 12, note: '精读 ResNet' },
    { id: 'log_16', date: daysAgoStr(78), paperId: 'paper_resnet',      minutes: 40, pages: 6, note: '补读经典 CV 论文' },
    { id: 'log_17', date: daysAgoStr(95), paperId: 'paper_transformer', minutes: 30, pages: 4, note: '预习 Attention 概念' },
  ];

  return {
    version: 1,
    isSeeded: true,
    updatedAt: new Date().toISOString(),
    papers,
    collections,
    highlights,
    relations,
    readingLogs,
    goals: {
      yearly: 36,
      monthly: 4,
      weekly: 1,
    },
    settings: {
      theme: 'light', // light | dark | paper
      aiProvider: 'gemini', // gemini | openai
      aiApiKey: '',
      aiBaseUrl: 'https://api.openai.com/v1',
      aiModel: 'gemini-4-hydrogen',
      gdriveClientId: '831489633008-8laivj28hlcp4119g2erk1vscsm9mfn0.apps.googleusercontent.com',
      gdriveAutoSync: true,
      gdriveLastSyncAt: '',
      gdriveFolderId: '',
    },
    deletedIds: {},
  };
}
