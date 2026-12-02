### Improved

- When an AI request fails, the advice above the service's message (check the key, top up the balance, wait for the rate limit) now follows the service's own error code and status: a used-up balance reported as a rate limit is called a balance problem, and a service's message that only mentions a limit no longer passes for one.
- Titles, suggested next messages, memory and inline completion send a model with a small context window only what fits in it, and a document's suggested title now reads the same opening the backend reads.
- In Research, a section that cites its source by number is kept even when the writer mistypes the source's address or leaves it off: the link is made from the source itself, instead of the section being sent back to be written again.
