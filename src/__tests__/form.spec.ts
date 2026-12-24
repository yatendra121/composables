import { describe, expect, test } from "vitest";
import { computed, reactive } from "vue";
import { objectToFormData, objectToQueryString } from "../form.js";

/** Declared as an interface on purpose: interfaces have no implicit index signature. */
interface Profile {
    name: string;
    address: { city: string };
}

const entries = (fd: FormData) => [...fd.entries()];

describe("objectToFormData", () => {
    test("sends top-level values under their own keys", () => {
        const fd = objectToFormData({ firstName: "John", age: 30 });

        expect(entries(fd)).toEqual([
            ["firstName", "John"],
            ["age", "30"]
        ]);
    });

    test("nests objects and arrays with bracketed keys", () => {
        const fd = objectToFormData({ address: { city: "Agra", geo: { lat: 1 } }, tags: ["a", "b"] });

        expect(entries(fd)).toEqual([
            ["address[city]", "Agra"],
            ["address[geo][lat]", "1"],
            ["tags[0]", "a"],
            ["tags[1]", "b"]
        ]);
    });

    test("passes files and blobs through, keeping a file's name", () => {
        const file = new File(["x"], "avatar.png", { type: "image/png" });
        const fd = objectToFormData({ avatar: file, attachments: [new Blob(["y"])] });

        expect((fd.get("avatar") as File).name).toBe("avatar.png");
        expect(fd.get("attachments[0]")).toBeInstanceOf(Blob);
    });

    test("a cleared field is sent as an empty string, nested ones too", () => {
        const fd = objectToFormData({ id: 1, bio: "", categoryId: null, address: { city: "", pin: null } });

        expect(entries(fd)).toEqual([
            ["id", "1"],
            ["bio", ""],
            ["categoryId", ""],
            ["address[city]", ""],
            ["address[pin]", ""]
        ]);
    });

    test("undefined and an empty array aren't sent", () => {
        expect(entries(objectToFormData({ id: 1, missing: undefined, tags: [] }))).toEqual([["id", "1"]]);
    });

    test("only copies own enumerable properties", () => {
        const data = Object.create({ inherited: "no" }) as Record<string, string>;
        data.own = "yes";

        expect(entries(objectToFormData(data))).toEqual([["own", "yes"]]);
    });
});

describe("objectToQueryString", () => {
    test("an empty object gives an empty string", () => {
        expect(objectToQueryString({})).toBe("");
    });

    test("percent-encodes keys and values", () => {
        expect(objectToQueryString({ q: "a&b c", filter: { status: 1 } })).toBe(
            "q=a%26b%20c&filter%5Bstatus%5D=1"
        );
    });

    test("leaves out files, which a query string can't carry", () => {
        expect(objectToQueryString({ file: new Blob(["x"]), page: 2 })).toBe("page=2");
    });

    test("a computed query string follows a reactive filter", () => {
        const filters = reactive({ status: 1, tags: [] as string[] });
        const query = computed(() => objectToQueryString(filters));

        expect(query.value).toBe("status=1");
        filters.tags.push("x");
        expect(query.value).toBe("status=1&tags%5B0%5D=x");
    });
});

describe("both helpers", () => {
    // One input with every kind of value, so the two disagree only on empty ones.
    const input = {
        name: "Jo",
        zero: 0,
        off: false,
        big: 10n,
        empty: "",
        none: null,
        missing: undefined,
        nan: NaN,
        badDate: new Date("nope"),
        at: new Date("2024-01-15T10:00:00.000Z"),
        onChange: () => 1,
        tag: Symbol("x"),
        nothing: {},
        address: { city: "Pune", pin: null }
    };
    const expected = [
        ["name", "Jo"],
        ["zero", "0"],
        ["off", "false"],
        ["big", "10"],
        ["empty", ""],
        ["none", ""],
        ["at", "2024-01-15T10:00:00.000Z"],
        ["address[city]", "Pune"],
        ["address[pin]", ""]
    ];

    test("objectToFormData sends 0, false, dates and empty values; leaves out undefined, NaN, functions", () => {
        expect(entries(objectToFormData(input))).toEqual(expected);
    });

    test("objectToQueryString sends the same pairs without the empty ones", () => {
        const pairs = objectToQueryString(input)
            .split("&")
            .map((pair) => pair.split("=").map(decodeURIComponent));

        expect(pairs).toEqual(expected.filter(([, value]) => value !== ""));
    });

    test("read a reactive() form like a plain object", () => {
        const form = reactive({ name: "Ann", address: { city: "X" } });

        expect(entries(objectToFormData(form))).toEqual([
            ["name", "Ann"],
            ["address[city]", "X"]
        ]);
        expect(objectToQueryString(form)).toBe("name=Ann&address%5Bcity%5D=X");
    });

    test("accept a value typed with an interface", () => {
        const profile: Profile = { name: "Jo", address: { city: "Pune" } };

        expect(objectToQueryString(profile)).toBe("name=Jo&address%5Bcity%5D=Pune");
        expect(objectToFormData(profile).get("address[city]")).toBe("Pune");
    });
});
