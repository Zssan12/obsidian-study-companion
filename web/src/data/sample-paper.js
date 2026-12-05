/* Built-in teaching paper (aligned 1:1 with A2 Hi-Fi v4) + sample Markdown study note. */

export const SAMPLE_PAPER_ID = 'builtin-longdoc-rag';
export const SAMPLE_MD_ID = 'builtin-rag-notes-md';

export const LONGDOC_PAPER = {
  id: SAMPLE_PAPER_ID,
  kind: 'structured-paper',
  fileName: 'LongDoc-RAG.pdf',
  title: 'LongDoc-RAG',
  ext: '.pdf',
  subtitleZh: '英文论文 · 14 页 · 教学示例',
  subtitleEn: 'English paper · 14 pages · Teaching example',
  pdfUrl: './assets/LongDoc-RAG.pdf',
  defaultGoalZh: '明天组会：这些结果能支持我的研究吗？',
  defaultGoalEn: "Tomorrow's meeting: do these findings support my research?",
  claims: [
    {
      id: 'a',
      labelZh: '主要发现',
      labelEn: 'Main finding',
      titleZh: '方法 A 的召回率提升了 8.4 个百分点',
      titleEn: 'Method A improved recall by 8.4 percentage points',
      summaryZh: '在 32 名参与者的内部问答集上，Recall@10 从 64.0% 提升至 72.4%。这个提升有明确的实验前提。',
      summaryEn: 'Recall@10 rose from 64.0% to 72.4% in an internal QA study with 32 participants. This gain applies to its experimental conditions.',
      page: 7,
      target: 'paragraph-0',
      section: '4.1 Main results',
      metric: '+8.4',
      unitZh: '个百分点',
      unitEn: 'percentage points',
    },
    {
      id: 'b',
      labelZh: '另一组实验',
      labelEn: 'Another experiment',
      titleZh: '方法 B 在另一数据集上提升了 6.1 个百分点',
      titleEn: 'Method B gained 6.1 percentage points on another dataset',
      summaryZh: '公开基准 B 包含 120 篇文档，使用三轮检索。它的结果不能直接拿来给方法 A 排名。',
      summaryEn: 'Public benchmark B contains 120 documents and uses three retrieval rounds. Its result cannot directly rank method A.',
      page: 9,
      target: 'paragraph-0',
      section: '4.2 Additional experiment',
      metric: '+6.1',
      unitZh: '个百分点',
      unitEn: 'percentage points',
    },
    {
      id: 'c',
      labelZh: '关键限制',
      labelEn: 'Key limitation',
      titleZh: '跨数据集的提升幅度，不能直接比较',
      titleEn: 'Gains across datasets cannot be directly compared',
      summaryZh: '两组实验的样本单位、数据集、温度和检索轮次不同；论文未报告同条件的 A/B 比较。',
      summaryEn: 'The experiments differ in sample unit, dataset, temperature and retrieval rounds. The paper reports no matched-condition A/B comparison.',
      page: 11,
      target: 'paragraph-0',
      section: '5 Limitations',
      metric: '4',
      unitZh: '项条件不同',
      unitEn: 'differences',
    },
  ],
  conditions: [
    { id: 'sample', nameZh: '样本与单位', nameEn: 'Sample and unit', aZh: '32 名参与者', aEn: '32 participants', bZh: '120 篇文档', bEn: '120 documents', same: false, pageA: 6, pageB: 9, targetRow: 'table-row-1' },
    { id: 'dataset', nameZh: '数据集', nameEn: 'Dataset', aZh: '内部问答集 A', aEn: 'Internal QA set A', bZh: '公开基准 B', bEn: 'Public benchmark B', same: false, pageA: 6, pageB: 9, targetRow: 'table-row-2' },
    { id: 'metric', nameZh: '评价指标', nameEn: 'Metric', aZh: 'Recall@10', aEn: 'Recall@10', bZh: 'Recall@10', bEn: 'Recall@10', same: true, pageA: 6, pageB: 9, targetRow: 'table-row-3' },
    { id: 'temperature', nameZh: '温度参数', nameEn: 'Temperature', aZh: '0.2', aEn: '0.2', bZh: '0.7', bEn: '0.7', same: false, pageA: 6, pageB: 9, targetRow: 'table-row-4' },
    { id: 'rounds', nameZh: '检索轮次', nameEn: 'Retrieval rounds', aZh: '1 轮', aEn: '1 round', bZh: '3 轮', bEn: '3 rounds', same: false, pageA: 6, pageB: 9, targetRow: 'table-row-5' },
  ],
  sections: [
    { key: 'intro', titleZh: '引言与问题', titleEn: 'Introduction and problem', page: 1, objectiveZh: '理解长文档阅读与跨页核对背景' },
    { key: 'method', titleZh: '方法与术语', titleEn: 'Methods and terminology', page: 3, objectiveZh: '区分 Recall@10 检索指标与答案正确率' },
    { key: 'setup', titleZh: '实验设置', titleEn: 'Experimental setup', page: 6, objectiveZh: '核查 Experiment A 的数据集、温度与检索轮次' },
    { key: 'results', titleZh: '结果与证据', titleEn: 'Results and evidence', page: 7, objectiveZh: '区分 8.4 个百分点绝对增益与相对增长' },
    { key: 'expb', titleZh: '另一组实验', titleEn: 'Another experiment', page: 9, objectiveZh: '核对 Experiment B 的 120 篇文档与 3 轮设置' },
    { key: 'limits', titleZh: '限制与结论', titleEn: 'Limitations and conclusion', page: 11, objectiveZh: '确认不可直接排序及 500 样本外推边界' },
  ],
  terms: {
    'Recall@10': {
      zh: '前 10 项的召回率',
      en: 'Recall in the top 10 results',
      textZh: '在所有相关资料中，有多少被前 10 条检索结果找回。这里的 72.4% 是召回率，不代表答案正确率。',
      textEn: 'The proportion of relevant items found in the top 10 results. Here, 72.4% is recall, not answer accuracy.',
      exampleZh: '例如一共 5 条相关资料，前 10 个结果找回 4 条，Recall@10 就是 80%。',
      exampleEn: 'For example, retrieving 4 of 5 relevant items in the top 10 gives Recall@10 of 80%.',
    },
    'percentage points': {
      zh: '百分点',
      en: 'Percentage points',
      textZh: '两个百分数直接相减的差。72.4% − 64.0% = 8.4 个百分点。',
      textEn: 'The arithmetic difference between two percentages: 72.4% minus 64.0% is 8.4 percentage points.',
      exampleZh: '它不等于相对增长 8.4%；此处相对增长约为 13.1%。',
      exampleEn: 'This is not an 8.4% relative increase. The relative increase here is about 13.1%.',
    },
    'cohort': {
      zh: '参与实验的一组对象',
      en: 'A group of study participants',
      textZh: '这里指 32 名参与者。它与另一组实验中的 120 篇文档不是同一种统计单位。',
      textEn: 'Here this means 32 participants. This is a different unit from the 120 documents in the other experiment.',
      exampleZh: '比较结果之前，先检查研究对象和评价单位是否一致。',
      exampleEn: 'Check whether the study populations and evaluation units match before comparing results.',
    },
    'temperature': {
      zh: '生成随机性参数',
      en: 'Generation randomness parameter',
      textZh: '温度是生成阶段的参数。原文分别报告 0.2 和 0.7；只凭这项信息，无法推断它具体造成了多少性能差异。',
      textEn: 'Temperature is a generation parameter. The paper reports 0.2 and 0.7. These values alone cannot establish how much performance difference temperature caused.',
      exampleZh: '需要同条件实验，才能分离方法本身带来的影响。',
      exampleEn: 'A matched-condition experiment is needed to isolate the effect of the method.',
    },
  },
  pages: [
    {
      number: 1, heading: 'LongDoc-RAG', section: 'Abstract',
      paragraphs: [
        'Retrieval-Augmented Recall in Long Documents',
        'This fictional teaching paper illustrates a reading task: finding a claim, checking its supporting evidence, and assessing whether two numerical results can be compared.',
        'We report two illustrative experiments on different datasets. The results are designed to demonstrate the importance of checking experimental conditions before making a decision.',
      ],
      keywords: '摘要 abstract 引言 overview',
      callout: 'Teaching fixture. Not a published research paper. All participants, datasets and results are fictional.',
    },
    {
      number: 2, heading: '1. Introduction', section: 'Motivation',
      paragraphs: [
        'Long documents distribute important information across multiple sections. A result may appear on one page while its assumptions are described elsewhere.',
        'A short summary can help readers orient themselves, but it should not replace checking the source. Our example separates the main result, experimental setup and limitations across pages 7, 6 and 11.',
      ],
      keywords: '背景 问题 motivation introduction',
    },
    {
      number: 3, heading: '2. Method', section: 'Retrieval and re-ranking',
      paragraphs: [
        'The pipeline retrieves candidate passages, re-ranks them, and provides selected passages as context for generation.',
        'Recall@10 is the fraction of all relevant items retrieved within the top ten results. It is a retrieval metric, not a measure of final answer correctness.',
      ],
      keywords: '方法 method RAG recall@10 术语 检索',
    },
    {
      number: 4, heading: '2.1 Evidence linking', section: 'From answer to source',
      paragraphs: [
        'Each reported claim is connected to a page and a specific evidence passage. Readers should be able to inspect that passage without losing the original question.',
        'A reference indicates where a claim can be checked. It does not establish that the claim is correct or that the reader has verified it.',
      ],
      keywords: '引用 source evidence 证据',
    },
    {
      number: 5, heading: '2.2 Reading procedure', section: 'Check before comparing',
      paragraphs: [
        'First, locate the numerical claim. Then inspect the study population, dataset, metric and retrieval settings.',
        'Finally, preserve both the finding and its conditions in a reading note. Missing evidence should be recorded as an open question rather than filled in with an assumption.',
      ],
      keywords: '流程 procedure 笔记 note',
    },
    {
      number: 6, heading: '3. Experimental setup', section: 'Experiment A',
      paragraphs: [
        'Experiment A used internal question-answer set A and a cohort of 32 participants. Retrieval was performed in a single round, with generation temperature set to 0.2.',
        'The evaluation metric was Recall@10. The same internal dataset was used for method A and its own baseline. These conditions apply to the results on page 7.',
      ],
      keywords: '条件 实验 temperature 温度 样本 cohort 32 rounds 轮次 数据集 setup',
      table: [['Condition', 'Experiment A'], ['Population', '32 participants'], ['Dataset', 'Internal QA set A'], ['Metric', 'Recall@10'], ['Temperature', '0.2'], ['Retrieval rounds', '1']],
    },
    {
      number: 7, heading: '4. Results', section: '4.1 Main results',
      paragraphs: [
        'On a cohort of 32 participants, method A improved Recall@10 from 64.0% to 72.4%, an increase of 8.4 percentage points over its baseline.',
        'The comparison uses the experiment A setup described on page 6. The increase is an absolute percentage-point difference; it is not an 8.4 percent relative increase.',
      ],
      keywords: '方法A method A 8.4 32 结果 recall evidence',
      table: [['System', 'Recall@10'], ['Baseline A', '64.0%'], ['Method A', '72.4%'], ['Absolute difference', '+8.4 percentage points']],
    },
    {
      number: 8, heading: '4.1 Discussion', section: 'Interpreting an increase',
      paragraphs: [
        'A larger increase over a baseline does not by itself establish superiority over another method evaluated on a different benchmark.',
        'The baseline, population and evaluation protocol define the scope of the result. Readers should carry those conditions forward when using a numerical claim.',
      ],
      keywords: 'discussion 讨论 差值 提升 baseline',
    },
    {
      number: 9, heading: '4.2 Additional experiment', section: 'Experiment B',
      paragraphs: [
        'On public benchmark B containing 120 documents, method B improved Recall@10 from 61.8% to 67.9% (+6.1 percentage points), with three retrieval rounds at temperature 0.7.',
        'This experiment uses its own baseline and a different dataset. Document counts and participant counts describe different units and cannot be treated as equivalent sample sizes.',
      ],
      keywords: '方法B method B 6.1 120 0.7 三轮 公开基准',
      table: [['Condition', 'Experiment B'], ['Corpus', '120 documents'], ['Dataset', 'Public benchmark B'], ['Metric', 'Recall@10'], ['Temperature', '0.7'], ['Retrieval rounds', '3']],
    },
    {
      number: 10, heading: '4.3 Comparison protocol', section: 'Requirements for a fair comparison',
      paragraphs: [
        'A direct comparison would require methods A and B to be evaluated on the same dataset, using the same measurement and a controlled retrieval and generation protocol.',
        'The two experiments in this example do not satisfy these requirements. Subtracting 6.1 from 8.4 does not estimate the advantage of A over B.',
      ],
      keywords: '比较 compare comparable 公平 条件',
    },
    {
      number: 11, heading: '5. Limitations', section: 'Scope of the evidence',
      paragraphs: [
        'Results are not directly comparable across datasets with different cohorts and retrieval settings. No matched-condition comparison of methods A and B is reported in this example.',
        'The reported gains should not be generalized to a new collection of 500 examples without evaluation. A small-scale test on the target dataset is an appropriate next step.',
      ],
      keywords: '局限 limitations 不可比 500 小样本 新数据 条件 复现',
    },
    {
      number: 12, heading: '6. Conclusion', section: 'A claim with its conditions',
      paragraphs: [
        'Method A improves its own baseline under experiment A conditions. Method B improves its own baseline under experiment B conditions.',
        'The evidence supports recording both findings with their limitations. It does not support ranking the two methods across these datasets.',
      ],
      keywords: '结论 conclusion 汇报',
    },
    {
      number: 13, heading: 'Appendix A', section: 'Terminology',
      paragraphs: [
        'Percentage points: the arithmetic difference between two percentages. A change from 64.0% to 72.4% is an increase of 8.4 percentage points.',
        'Cohort: a group of participants. Recall@10: the share of relevant items found in the top ten retrieved items. Temperature: a parameter controlling generation sampling.',
      ],
      keywords: '术语 terminology glossary 单词 百分点 percentage points',
    },
    {
      number: 14, heading: 'About this document', section: 'Prototype disclosure',
      paragraphs: [
        'This document was authored for an HCI interactive prototype. The paper, datasets, populations and numerical results are fictional. They are not participant-study findings.',
        'Prepared explanations in the prototype are local examples, while uploaded documents run client-side retrieval and optional Live AI. User notes stay in this browser unless exported.',
      ],
      keywords: '说明 disclosure demo 虚构 示例 隐私',
    },
  ],
};

export const SAMPLE_MARKDOWN_CONTENT = `# RAG Evaluation Checklist — Reading Notes

## 1. Why Retrieval Metrics Differ from Answer Accuracy

Recall@k measures whether relevant evidence chunks appear in the top-k retrieved context. However, high retrieval recall does not guarantee faithful generation if the prompt context is overloaded or contradictory.

When reading papers on retrieval-augmented generation, always separate:
- Retrieval settings (chunk size, top-k, multi-round reranking)
- Generation settings (model family, temperature, system instructions)
- Evaluation unit (individual questions, participant cohorts, or document-level accuracy)

## 2. Avoiding Invalid Cross-Benchmark Comparisons

Two numbers reported on different datasets cannot establish superiority by simple subtraction. Differences in query difficulty, corpus size, and baseline strength often dominate small metric deltas.

Before citing an improvement in a group meeting, verify whether both systems shared the exact same benchmark split, metric definition, and compute budget.

## 3. Practical Small-Scale Validation

Before applying a published pipeline to a custom domain dataset (such as 500 internal examples), run a controlled pilot on 30 to 50 representative queries and log failure cases by retrieval miss vs. synthesis hallucination.

## 4. Recording Traceable Study Notes

A trustworthy research note keeps three parts together: the empirical claim, the conditions or limitations under which it held, and open questions that still require verification in the original source.
`;
