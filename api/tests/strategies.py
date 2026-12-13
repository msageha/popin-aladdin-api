"""入力の生成と、JSON としての比較。"""

import json

from hypothesis import strategies as st

# XML 1.0 の文書に書ける文字 (Char)。SOAP の XML を通る値の生成に使う。
xml_text = st.text(
    alphabet=st.sampled_from("\t\n\r")
    | st.characters(
        min_codepoint=0x20, exclude_categories=["Cs"], exclude_characters="\ufffe\uffff"
    )
)

# XML 1.0 \u306e Char \u306b\u542b\u307e\u308c\u306a\u3044\u6587\u5b57\u3092 1 \u3064\u4ee5\u4e0a\u542b\u3080\u6587\u5b57\u5217\u3002\u5b64\u7acb\u3057\u305f surrogate \u306f\u9664\u304f (JSON \u306e\u672c\u6587\u306b
# \u76f4\u63a5\u306f\u66f8\u3051\u306a\u3044\u306e\u3067\u3001\u5225\u306e\u30c6\u30b9\u30c8\u304c escape \u3057\u305f\u672c\u6587\u3067\u78ba\u304b\u3081\u308b)\u3002
xml_forbidden_text = st.builds(
    lambda before, forbidden, after: before + forbidden + after,
    xml_text,
    st.sampled_from(
        [chr(code) for code in range(0x20) if chr(code) not in "\t\n\r"]
        + ["\ufffe", "\uffff"]
    ),
    xml_text,
)


def as_json(value: object) -> str:
    """
    JSON の値として比べるための表現。

    Python の == は True と 1、False と 0 を等しいとみなし、JSON の型の違いを見逃す。
    """
    return json.dumps(value, sort_keys=True)


def _json_values(scalars: st.SearchStrategy[object]) -> st.SearchStrategy[object]:
    return st.recursive(
        scalars,
        lambda children: (
            st.lists(children, max_size=3)
            | st.dictionaries(st.text(), children, max_size=3)
        ),
        max_leaves=5,
    )


non_boolean_json = _json_values(
    st.none()
    | st.integers()
    | st.floats(allow_nan=False, allow_infinity=False)
    | st.text()
)
non_number_json = _json_values(st.none() | st.booleans() | st.text())
