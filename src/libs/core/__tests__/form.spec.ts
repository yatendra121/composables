import { objectToFormData, objectToQueryString } from "../form";
import { describe, expect, test, it, vi } from "vitest";

/** Declared as an interface on purpose: interfaces have no implicit index signature. */
interface Profile {
    name: string;
    address: { city: string };
}

describe("objectToFormData", () => {
    test("returns a FormData instance", () => {
        const formData = objectToFormData({ firstName: "John", lastName: "Doe" });
        expect(formData).toBeInstanceOf(FormData);
        expect(formData.get("firstName")).toBe("John");
        expect(formData.get("lastName")).toBe("Doe");
    });

    test("appends into a provided FormData instance instead of creating a new one", () => {
        const existing = new FormData();
        existing.append("pre", "filled");

        const result = objectToFormData({ name: "John" }, existing);

        expect(result).toBe(existing);
        expect(result.get("pre")).toBe("filled");
        expect(result.get("name")).toBe("John");
    });

    test("flattens nested objects using bracket notation", () => {
        const data = {
            name: "John Doe",
            address: { street: "123 Main St", city: "Anytown", state: "CA" }
        };

        const formData = objectToFormData(data);

        expect(formData.get("name")).toBe("John Doe");
        expect(formData.get("address[street]")).toBe("123 Main St");
        expect(formData.get("address[city]")).toBe("Anytown");
        expect(formData.get("address[state]")).toBe("CA");
    });

    test("flattens deeply nested objects (3 levels)", () => {
        const data = { a: { b: { c: "deep" } } };

        const formData = objectToFormData(data);

        expect(formData.get("a[b][c]")).toBe("deep");
    });

    test("treats arrays as objects keyed by index", () => {
        const data = { tags: ["x", "y", "z"] };

        const formData = objectToFormData(data);

        expect(formData.get("tags[0]")).toBe("x");
        expect(formData.get("tags[1]")).toBe("y");
        expect(formData.get("tags[2]")).toBe("z");
    });

    test("serializes Date values to ISO strings", () => {
        const data = { name: "John Doe", dob: new Date("1980-01-01") };

        const formData = objectToFormData(data);

        expect(formData.get("dob")).toBe("1980-01-01T00:00:00.000Z");
    });

    test("appends File values with their filename", () => {
        const file = new File(["hello"], "greeting.txt", { type: "text/plain" });
        const data = { document: file };

        const formData = objectToFormData(data);
        const stored = formData.get("document");

        expect(stored).toBeInstanceOf(File);
        expect((stored as File).name).toBe("greeting.txt");
    });

    test("appends Blob values (without a filename)", () => {
        const data = {
            name: "John Doe",
            avatar: new Blob(["avatar-data"], { type: "image/png" })
        };

        const formData = objectToFormData(data);
        const blob = formData.get("avatar");

        expect(blob).toBeInstanceOf(Blob);
        expect((blob as Blob).type).toBe("image/png");
    });

    test("ignores null and undefined values", () => {
        const data = { name: "John Doe", age: null, phone: undefined };

        const formData = objectToFormData(data);

        expect(formData.get("name")).toBe("John Doe");
        expect(formData.get("age")).toBeNull();
        expect(formData.get("phone")).toBeNull();
    });

    test("coerces non-empty primitives to strings", () => {
        const data = { count: 5, active: true };

        const formData = objectToFormData(data);

        expect(formData.get("count")).toBe("5");
        expect(formData.get("active")).toBe("true");
    });

    test("keeps 0 and false, which are real values", () => {
        const formData = objectToFormData({ zero: 0, flag: false, nested: { zero: 0 } });

        expect(formData.get("zero")).toBe("0");
        expect(formData.get("flag")).toBe("false");
        expect(formData.get("nested[zero]")).toBe("0");
    });

    test("still drops empty strings", () => {
        const formData = objectToFormData({ empty: "", kept: "yes" });

        expect(formData.get("empty")).toBeNull();
        expect(formData.get("kept")).toBe("yes");
    });

    test("skips an invalid Date instead of throwing", () => {
        const formData = objectToFormData({ bad: new Date("nope"), kept: "yes" });

        expect(formData.get("bad")).toBeNull();
        expect(formData.get("kept")).toBe("yes");
    });

    test("does not need a global File, which Node 18 lacks", () => {
        vi.stubGlobal("File", undefined);
        try {
            const formData = objectToFormData({ nested: { a: 1 }, blob: new Blob(["x"]) });

            expect(formData.get("nested[a]")).toBe("1");
            expect(formData.get("blob")).toBeInstanceOf(Blob);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    test("only copies own enumerable properties", () => {
        const proto = { inherited: "nope" };
        const data = Object.create(proto);
        data.own = "yes";

        const formData = objectToFormData(data);

        expect(formData.get("own")).toBe("yes");
        expect(formData.get("inherited")).toBeNull();
    });
});

describe("interface-typed input", () => {
    const profile: Profile = { name: "Jo", address: { city: "Pune" } };

    test("objectToFormData accepts a value typed with an interface", () => {
        const fd = objectToFormData(profile);
        expect(fd.get("name")).toBe("Jo");
        expect(fd.get("address[city]")).toBe("Pune");
    });

    test("objectToQueryString accepts a value typed with an interface", () => {
        expect(objectToQueryString(profile)).toBe("name=Jo&address%5Bcity%5D=Pune");
    });
});

describe("objectToQueryString", () => {
    it("returns an empty string for an empty object", () => {
        expect(objectToQueryString({})).toBe("");
    });

    it("converts a simple object to a query string", () => {
        const obj = { name: "John Doe", age: 30, active: true };
        expect(objectToQueryString(obj)).toBe("name=John%20Doe&age=30&active=true");
    });

    it("encodes nested objects with bracketed (and percent-encoded) keys", () => {
        const obj = {
            user: { name: "John Doe", age: 30, active: true },
            location: { city: "New York", state: "NY" }
        };

        expect(objectToQueryString(obj)).toBe(
            "user%5Bname%5D=John%20Doe&user%5Bage%5D=30&user%5Bactive%5D=true&location%5Bcity%5D=New%20York&location%5Bstate%5D=NY"
        );
    });

    it("encodes arrays by index", () => {
        expect(objectToQueryString({ ids: [1, 2] })).toBe("ids%5B0%5D=1&ids%5B1%5D=2");
    });

    it("keeps falsy scalars (0 and false)", () => {
        expect(objectToQueryString({ a: 0, b: false })).toBe("a=0&b=false");
    });

    it("leaves out null, undefined, empty strings and NaN, like objectToFormData", () => {
        expect(objectToQueryString({ a: null, b: undefined, c: "", d: NaN, e: 1 })).toBe("e=1");
    });

    it("percent-encodes reserved characters in keys and values", () => {
        expect(objectToQueryString({ q: "a&b c" })).toBe("q=a%26b%20c");
    });

    it("applies an explicit prefix to top-level keys", () => {
        expect(objectToQueryString({ x: 1 }, "p")).toBe("p%5Bx%5D=1");
    });

    it("serializes Date values to ISO strings, nested ones too", () => {
        const date = new Date("2024-01-15T10:00:00.000Z");
        expect(decodeURIComponent(objectToQueryString({ from: date, range: { to: date } }))).toBe(
            "from=2024-01-15T10:00:00.000Z&range[to]=2024-01-15T10:00:00.000Z"
        );
    });

    it("leaves out an invalid Date instead of throwing", () => {
        expect(objectToQueryString({ from: new Date("nope"), b: 1 })).toBe("b=1");
    });

    it("leaves out a Blob, which a query string can't carry", () => {
        expect(objectToQueryString({ file: new Blob(["x"]), b: 1 })).toBe("b=1");
    });

    it("omits nested empty objects (they produce no pairs)", () => {
        expect(objectToQueryString({ a: {}, b: 1 })).toBe("b=1");
    });
});

describe("objectToFormData and objectToQueryString agree", () => {
    test("they send the same keys and values for the same input", () => {
        const input = {
            name: "Jo",
            zero: 0,
            off: false,
            empty: "",
            none: null,
            missing: undefined,
            nan: NaN,
            bad: new Date("nope"),
            at: new Date("2024-01-15T10:00:00.000Z"),
            tags: ["a", "b"],
            address: { city: "Pune", pin: null },
            nothing: {}
        };

        const fromFormData = [...objectToFormData(input).entries()];
        const fromQuery = objectToQueryString(input)
            .split("&")
            .map((pair) => pair.split("=").map(decodeURIComponent));

        expect(fromQuery).toEqual(fromFormData);
        expect(fromQuery.map(([key]) => key)).toEqual([
            "name",
            "zero",
            "off",
            "at",
            "tags[0]",
            "tags[1]",
            "address[city]"
        ]);
    });
});
