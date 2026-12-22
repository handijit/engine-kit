import { describe, expect, test } from "vitest";

import { auditDialogs } from "../../lib/testing";

describe("auditDialogs", () => {
  test("should name every dialog that would drop what is typed", () => {
    expect(
      auditDialogs({
        pages: {
          "pages/b.tsx": `<Modal title="A"><FormGrid /></Modal>`,
          "pages/a.tsx": `<FormDialog title="A"><Field /></FormDialog>
            <FormDialog title="B" />`,
        },
      })
    ).toEqual([
      "pages/a.tsx: FormDialog; WriteFormDialog keeps what is typed",
      "pages/a.tsx: FormDialog; WriteFormDialog keeps what is typed",
      "pages/b.tsx: a Modal with fields; WriteFormDialog keeps them",
    ]);
  });

  test("should pass app-kit's dialog, a modal without fields, a comment and one named as a read", () => {
    expect(
      auditDialogs({
        pages: {
          "a.tsx": `// <FormDialog> once stood here
            /* <Modal><Field /></Modal> */
            <WriteFormDialog isWrite={false}><Field /></WriteFormDialog>
            <Modal title="Belge"><p>Metin</p></Modal><Modal title="Boş" /><Field />`,
          "pages/find.tsx": `<Modal title="Bul"><Field /></Modal>`,
        },
        reads: ["find.tsx"],
      })
    ).toEqual([]);
  });
});
