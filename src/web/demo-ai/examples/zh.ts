import type { Example } from "../demo-examples";

/** The answers kept for samples/AI 写的草稿.md, block by block as it is
 *  written there (samples.test.ts holds the two together). */
export const zhExample: Example = {
  blocks: [
    {
      was: "# 关于远程办公的一些思考",
      translate: "# Some Thoughts on Remote Work",
    },
    {
      was: "在当今这个快速发展的时代，远程办公已经成为了一个越来越重要的话题。随着科技的不断进步和发展，越来越多的公司开始尝试远程办公这种全新的工作模式。总的来说，远程办公既有优点，也有缺点，我们需要全面地、客观地、辩证地去看待这个问题。",
      polish:
        "远程办公正成为越来越多公司的选择。它有优点，也有缺点，值得客观地看。",
      shorten: "远程办公越来越常见，有利也有弊。",
      translate:
        "More and more companies are trying remote work. It has advantages and drawbacks, and both deserve a clear look.",
    },
    {
      was: "首先，远程办公可以节省大量的通勤时间。对于很多住在城市边缘的员工来说，每天花在路上的时间可能高达两三个小时，这无疑是一种巨大的浪费。如果能在家办公，这些时间就可以被用来做更有意义的事情，比如陪伴家人、锻炼身体或者学习新的技能，从而提高生活的质量和幸福感。",
      polish:
        "首先，远程办公省下了通勤时间。住在城市边缘的员工，每天在路上可能要花两三个小时。在家办公，这些时间可以用来陪家人、锻炼或学习新技能。",
      shorten: "它省下通勤时间：每天两三个小时，可以留给家人、锻炼和学习。",
      translate:
        "First, remote work saves the commute. For people who live at the edge of a city, that can be two or three hours a day. Working from home gives those hours back: to family, to exercise, to learning something new.",
    },
    {
      was: "其次，远程办公也带来了一些不容忽视的挑战。由于同事之间缺少面对面的交流，沟通的效率可能会有所下将，一些本来几句话就能说清楚的事情，往往需要来来回回发好几封邮件才能够得到解决。另外，家里的环境也不一定适合工作，孩子的吵闹、外卖的敲门声，都可能打断我们的思路，让人很难集中注意力。",
      polish:
        "其次，远程办公也带来挑战。同事之间少了面对面的交流，沟通效率可能下降：本来几句话能说清的事，往往要来回发好几封邮件。家里的环境也未必适合工作，孩子的吵闹、外卖的敲门声，都会打断思路。",
      shorten: "但沟通效率会下降，几句话的事要来回发邮件；在家也容易被打断。",
      translate:
        "Second, it brings problems of its own. Without talking face to face, colleagues communicate less efficiently: what a few words would settle takes several emails back and forth. Home is not always a place to work either. A noisy child or a delivery at the door breaks one's train of thought.",
    },
    {
      was: "在这种情况下的时候，对于公司来说，管理层面上的问题也是需要被考虑进去的一个方面，因为员工不在办公室的话，那么如何对员工的工作进行有效的评估和考核，以及如何保持团队的凝聚力和向心力，这些都是在实行远程办公的过程当中所必须要去面对和解决的问题，而这些问题的解决也并不是一朝一夕就能够完成的事情。",
      polish:
        "对公司来说，管理也是问题：员工不在办公室，怎样评估和考核他们的工作，怎样保持团队的凝聚力，都要在实行远程办公的过程中解决，而且不是一朝一夕的事。",
      shorten:
        "对公司来说，考核员工、保持团队凝聚力都更难，也不是一朝一夕能解决的。",
      translate:
        "For a company, management is a problem too. With employees out of the office, how to evaluate their work and how to keep the team together both have to be worked out along the way, and neither is solved overnight.",
    },
    {
      was: "再次，我们也应该看到，远程办公对员工的自律性提出了更高的要求。没有了上司在身边监督，有些人可能会变得拖沓，把工作一推再推，最后导致效率底下。因此，养成良好的工作习惯，制定清晰的计划，是每一个远程工作者都必需具备的能力。",
      polish:
        "再次，远程办公对自律的要求更高。没有上司在身边，有些人会变得拖沓，把工作一推再推，效率低下。养成良好的工作习惯、制定清晰的计划，是每个远程工作者必须具备的能力。",
      shorten: "它还要求更强的自律：没人监督，容易拖沓。",
      translate:
        "Third, remote work asks more self-discipline of people. With no manager nearby, some put work off again and again, and get little done. Good habits and a clear plan are what every remote worker needs.",
    },
    {
      was: "综上所述，远程办公是一把双刃剑。只有扬长避短，才能真正发挥它的作用。相信在不久的将来，随着各种协作工具的不断完善，远程办公一定会迎来更加广阔的发展前景。",
      polish:
        "总之，远程办公是一把双刃剑，扬长避短才能发挥它的作用。随着协作工具不断完善，它的前景会更广阔。",
      shorten: "远程办公是一把双刃剑，扬长避短才用得好。",
      translate:
        "In short, remote work cuts both ways: it works when its strengths are used and its weaknesses avoided. As the tools for working together improve, it will have more room to grow.",
    },
  ],
  expand: {
    after: 3,
    text: "举个例子：一位产品经理想确认某个按钮的文案，在办公室里转身问一句就行；远程时，她要先发消息，等对方看到，再约一个十五分钟的会。事情本身没有变难，变长的是等待。",
  },
  slips: [
    { block: 3, anchor: "下将", comment: "错别字。", suggestion: "下降" },
    {
      block: 4,
      comment: "整段是一句话，读到一半就忘了开头。可以拆成两三句。",
    },
    { block: 5, anchor: "底下", comment: "应为“低下”。", suggestion: "低下" },
    { block: 5, anchor: "必需", comment: "应为“必须”。", suggestion: "必须" },
  ],
  summary:
    "这篇草稿讨论远程办公的利弊。好处是省下通勤时间；难处是沟通效率下降、在家容易分心、公司难以考核员工和凝聚团队，对个人自律的要求也更高。结论是扬长避短。",
};
