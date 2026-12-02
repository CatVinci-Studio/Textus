### New

- A custom endpoint can be set up as the server it really is (Settings > Textus AI > the endpoint > Server): a relay in front of DeepSeek, Doubao (Ark) or MiniMax, or one of them at another address, then gets that service's thinking switches and answer limits, which only the service's own address used to get.

### Improved

- Textus AI shows a long document whole to as many models as can read it, by each model's own context size: a model that reads 128k tokens or more takes up to 120,000 characters whole, at Mistral, Groq, Moonshot, Zhipu, Qwen and Doubao too, and a model with a small window is no longer sent more of the document and conversation than it can read.
- A model whose service turns down thinking settings, streaming or tools is asked once more without them and remembered, whatever words its error uses; a request turned down for another reason, such as a picture the service can't read, is no longer sent twice.
- The grammar check, what Textus AI remembers after an exchange, the skills it offers to save, and Research's genre, questions and title come back through the model's structured answer channel where the model has one, instead of being picked out of its prose; a grammar check whose answer can't be read says it failed instead of quietly asking again.
- Web search results from Brave show every character their snippets encode (dashes, ellipses, non-breaking spaces), not only quotes and ampersands.
