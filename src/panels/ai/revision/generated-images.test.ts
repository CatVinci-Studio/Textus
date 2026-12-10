import { describe, expect, it, vi } from "vitest";
import {
  discardGeneratedImage,
  generatedAlt,
  generatedImageData,
  generatedImageFailure,
  generatedImageUrl,
  loadGeneratedImage,
  redrawGeneratedImage,
  rememberSaved,
  savedSrc,
  generatedIdsIn,
  generatedImageId,
  generatedImageSize,
  generatedImageSrc,
  hasGeneratedImage,
  joinedText,
  parseImageProposal,
  picturesState,
  showGeneratedImages,
  withSavedSrc,
  withoutPicture,
} from "./generated-images";
import { noteBegunPicture, withBegunPictures } from "./begun-pictures";

const backend = vi.hoisted(() => ({
  generatedImage: vi.fn(),
  discardGeneratedImage: vi.fn(() => Promise.resolve()),
  redrawGeneratedImage: vi.fn(() => Promise.resolve()),
}));
vi.mock("../../../platform/ipc", () => ({ ai: backend }));

const call = (args: object) => JSON.stringify(args);

describe("parseImageProposal", () => {
  it("proposes the picture as an image after its anchor", () => {
    const proposal = parseImageProposal(
      call({
        prompt: "A harbour at dusk",
        alt: "A [quiet]\nharbour",
        action: "insert_after",
        anchor: "The boats came in.",
        image: { id: "abc1", width: 1024, height: 768 },
      }),
    );
    expect(proposal).toEqual({
      action: "insert_after",
      anchor: "The boats came in.",
      context: undefined,
      text: `![A quiet harbour](${generatedImageSrc("abc1")})`,
      image: {
        id: "abc1",
        alt: "A quiet harbour",
        width: 1024,
        height: 768,
        pending: false,
      },
    });
  });

  it("marks a picture still being made, and keeps its size for its frame", () => {
    const proposal = parseImageProposal(
      call({
        prompt: "A harbour at dusk",
        alt: "Harbour",
        action: "append",
        image: { id: "abc2", width: 1536, height: 1024, pending: true },
      }),
    );
    expect(proposal?.image?.pending).toBe(true);
    expect(generatedImageSize("abc2")).toMatchObject({
      width: 1536,
      height: 1024,
    });
  });

  it("proposes nothing for a call that made no picture", () => {
    expect(
      parseImageProposal(
        call({ prompt: "x", action: "append", not_generated: "refused" }),
      ),
    ).toBeNull();
    // A place it can't go.
    expect(
      parseImageProposal(call({ action: "insert_after", image: { id: "a1" } })),
    ).toBeNull();
    expect(parseImageProposal("{")).toBeNull();
  });
});

describe("the placeholder src", () => {
  it("becomes the saved src, in <> when it holds a space", () => {
    const text = `![Boats](${generatedImageSrc("ab2")})`;
    expect(hasGeneratedImage(text)).toBe(true);
    expect(withSavedSrc(text, "ab2", "assets/boats.png")).toBe(
      "![Boats](assets/boats.png)",
    );
    expect(withSavedSrc(text, "ab2", "assets/my boats.png")).toBe(
      "![Boats](<assets/my boats.png>)",
    );
  });

  it("becomes the vault's embed, the whole picture, where it writes wiki links", () => {
    const text = `Before\n\n![Boats](${generatedImageSrc("ab2")})\n\nAfter`;
    expect(withSavedSrc(text, "ab2", "../boats.png", "![[boats.png]]")).toBe(
      "Before\n\n![[boats.png]]\n\nAfter",
    );
  });

  it("is a stand-in the preview keeps until the picture is loaded", () => {
    const text = `![Boats](${generatedImageSrc("ab3")})`;
    const shown = showGeneratedImages(text);
    // A data: src the renderer keeps, its id still readable for the frame.
    const src = /\]\((.+)\)$/.exec(shown)![1];
    expect(src).toMatch(/^data:image\/gif;/);
    expect(generatedImageId(src)).toBe("ab3");
    expect(generatedImageId(generatedImageSrc("ab3"))).toBe("ab3");
    expect(generatedImageId("assets/boats.png")).toBeNull();
    expect(showGeneratedImages("no picture")).toBe("no picture");
  });
});

describe("pictures in a proposal's text", () => {
  const text = `The tide went out.\n\n![Boats at dusk](${generatedImageSrc("c1")})\n\nThe boats came back.`;

  it("are found, with their alt text", () => {
    expect(generatedIdsIn(text)).toEqual(["c1"]);
    expect(generatedAlt(text, "c1")).toBe("Boats at dusk");
    // Not loaded yet: still being made, which Accept waits for.
    expect(picturesState(text)).toBe("painting");
    expect(picturesState("No picture.")).toBe("ready");
  });

  it("one that wasn't made is left out, with the blank line it stood on", () => {
    expect(withoutPicture(text, "c1")).toBe(
      "The tide went out.\n\nThe boats came back.",
    );
    expect(withoutPicture(`![x](${generatedImageSrc("c2")})`, "c2")).toBe("");
  });

  it("a picture joins text next to the paragraph that quotes its anchor", () => {
    const draft = "One.\n\nTwo, three.\n\nFour.";
    const picture = "![P](textus-generated:p1)";
    expect(joinedText(draft, "Two", "insert_after", picture)).toBe(
      `One.\n\nTwo, three.\n\n${picture}\n\nFour.`,
    );
    expect(joinedText(draft, "three.", "insert_before", picture)).toBe(
      `One.\n\n${picture}\n\nTwo, three.\n\nFour.`,
    );
    expect(joinedText(draft, "Four.", "insert_after", picture)).toBe(
      `${draft}\n\n${picture}`,
    );
    expect(joinedText(draft, "One.", "insert_before", picture)).toBe(
      `${picture}\n\n${draft}`,
    );
    // Not there, or there twice: nowhere to put it.
    expect(joinedText(draft, "Five", "insert_after", picture)).toBeNull();
    expect(joinedText("A. A.", "A.", "insert_after", picture)).toBeNull();
  });
});

describe("pictures written into streaming text", () => {
  const line = "![港口](textus-picture:16:9 A harbour at dawn (mist))";

  it("show as their picture once begun, never as the line", () => {
    const text = `One.\n\n${line}\n\nTwo.`;
    expect(withBegunPictures("w1", text)).toBe("One.\n\n\nTwo.");
    noteBegunPicture("w1", line, "k3f9qz", { width: 1536, height: 1024 });
    expect(withBegunPictures("w1", text)).toBe(
      "One.\n\n![港口](textus-generated:k3f9qz)\n\nTwo.",
    );
    expect(generatedImageSize("k3f9qz")).toEqual({
      width: 1536,
      height: 1024,
    });
    // Another call's line isn't this picture.
    expect(withBegunPictures("w2", text)).toBe("One.\n\n\nTwo.");
  });

  it("leave out a line still being written", () => {
    expect(withBegunPictures("w3", "One.\n\n![港")).toBe("One.\n");
    expect(withBegunPictures("w3", "One.\n\n!")).toBe("One.\n");
    expect(withBegunPictures("w3", "Wow!")).toBe("Wow!");
    expect(withBegunPictures("w3", "One.\n\n![a](b.png)")).toBe(
      "One.\n\n![a](b.png)",
    );
  });
});

describe("an accepted picture", () => {
  it("lets its bytes go once saved, its address kept for its card", async () => {
    backend.generatedImage.mockResolvedValueOnce({
      mime: "image/png",
      dataBase64: "iVBORw0KGgo=",
    });
    expect(await loadGeneratedImage("s1")).toBe(true);
    expect(generatedImageData("s1")?.dataBase64).toBe("iVBORw0KGgo=");
    rememberSaved("s1", "images/s1.png");
    expect(generatedImageData("s1")).toBeNull();
    expect(generatedImageUrl("s1")).toMatch(/^blob:/);
  });

  it("rejected after an undo, keeps its file and its card's picture", async () => {
    backend.generatedImage.mockResolvedValueOnce({
      mime: "image/png",
      dataBase64: "iVBORw0KGgo=",
    });
    await loadGeneratedImage("s2");
    rememberSaved("s2", "images/s2.png");
    backend.discardGeneratedImage.mockClear();
    discardGeneratedImage("s2");
    // Its card still shows it; the backend's copy went when it was saved.
    expect(generatedImageUrl("s2")).toMatch(/^blob:/);
    expect(backend.discardGeneratedImage).not.toHaveBeenCalled();
    expect(savedSrc("s2")).toBe("images/s2.png");
    // Accepted again, it is the saved file: nothing asked of the backend.
    backend.generatedImage.mockClear();
    expect(await loadGeneratedImage("s2")).toBe(true);
    expect(backend.generatedImage).not.toHaveBeenCalled();
    expect(generatedImageFailure("s2")).toBeNull();
  });

  it("drawn again after an undo, is fetched anew and saved anew", async () => {
    const png = {
      mime: "image/png",
      dataBase64: "iVBORw0KGgo=",
      ext: "png",
      width: 1,
      height: 1,
    };
    backend.generatedImage.mockResolvedValueOnce(png);
    await loadGeneratedImage("s3");
    rememberSaved("s3", "images/s3.png");
    backend.generatedImage.mockResolvedValueOnce(png);
    expect(await redrawGeneratedImage("s3", "again")).toBe(true);
    expect(savedSrc("s3")).toBeUndefined();
    expect(generatedImageData("s3")?.dataBase64).toBe("iVBORw0KGgo=");
  });
});
