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

# XML 1.0 の Char に含まれない文字を 1 つ以上含む文字列。孤立した surrogate は除く (JSON の本文に
# 直接は書けないので、別のテストが escape した本文で確かめる)。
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
