import type { Example } from "../demo-examples";

/** The answers kept for samples/AI draft.md, block by block as it is
 *  written there (samples.test.ts holds the two together). */
export const enExample: Example = {
  blocks: [
    {
      was: "# Some Thoughts on Remote Work",
      translate: "# 关于远程办公的几点想法",
    },
    {
      was: "In today's fast-paced and ever-changing world, remote work has become an increasingly important topic of discussion. As technology continues to advance and evolve, more and more companies are begining to explore this new and innovative way of working.",
      polish:
        "Remote work has become an important topic. As technology advances, more companies are beginning to explore it.",
      shorten: "More and more companies are trying remote work.",
      translate:
        "远程办公已经是一个重要的话题。技术在进步，越来越多的公司开始尝试它。",
    },
    {
      was: "First of all, remote work saves a significant amount of time that would otherwise be spent commuting. Employees can use this time for more meaningful activities, such as spending time with family, exercising, or learning new skills, which can ultimately lead to an improved quality of life.",
      polish:
        "First, remote work saves the time otherwise spent commuting. Employees can spend it with family, exercising, or learning new skills, which improves their quality of life.",
      shorten:
        "It saves commuting time, which people can give to family, exercise or learning.",
      translate:
        "首先，远程办公省下了通勤的时间。员工可以用它陪家人、锻炼或学习新技能，生活质量也随之提高。",
    },
    {
      was: "In terms of the situation regarding the management side of things, it is also the case that there are a number of issues that need to be taken into consideration, due to the fact that when employees are not in the office, it becomes more difficult to evaluate their work and to maintain the cohesion of the team in an effective manner.",
      polish:
        "Management has its own problems: when employees are not in the office, it is harder to evaluate their work and to keep the team together.",
      shorten:
        "But managers find it harder to evaluate work and hold a team together.",
      translate:
        "管理上也有问题：员工不在办公室，评估他们的工作、保持团队的凝聚力都更难。",
    },
    {
      was: "In conclusion, remote work is a double-edged sword. Only by making the most of its advantages and avoiding it's disadvantages can we truely unlock its full potential.",
      polish:
        "In conclusion, remote work is a double-edged sword. Only by making the most of its advantages and avoiding its disadvantages can we truly unlock its potential.",
      shorten:
        "Remote work cuts both ways: use its strengths, avoid its weaknesses.",
      translate:
        "总之，远程办公是一把双刃剑。只有扬长避短，才能真正发挥它的潜力。",
    },
  ],
  expand: {
    after: 2,
    text: "Consider a designer who lives ninety minutes from the office. Three hours a day on a train add up to fifteen hours a week, nearly two working days. At home, those hours are hers again.",
  },
  slips: [
    {
      block: 1,
      anchor: "begining",
      comment: "Spelling.",
      suggestion: "beginning",
    },
    {
      block: 3,
      comment:
        "One long sentence with several filler phrases (“in terms of”, “due to the fact that”). It could say the same in half the words.",
    },
    {
      block: 4,
      anchor: "it's disadvantages",
      comment: "The possessive is “its”.",
      suggestion: "its disadvantages",
    },
    { block: 4, anchor: "truely", comment: "Spelling.", suggestion: "truly" },
  ],
  summary:
    "The draft weighs remote work: it saves commuting time, which people can give to family, exercise and learning, but it makes evaluating work and keeping a team together harder. It concludes that remote work pays off only when its strengths are used and its weaknesses avoided.",
};
