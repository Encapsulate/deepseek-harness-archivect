def merge_sorted(a: list, b: list) -> list:
    """Merge two ascending-sorted lists into one ascending-sorted list.

    Linear two-pointer merge: O(len(a) + len(b)) time and space. Input lists
    are not mutated. Ties keep the element from ``a`` first.

    >>> merge_sorted([1, 4, 7], [2, 3, 8])
    [1, 2, 3, 4, 7, 8]
    >>> merge_sorted([], [0, 5])
    [0, 5]
    """
    out: list = []
    i = j = 0
    while i < len(a) and j < len(b):
        if a[i] <= b[j]:
            out.append(a[i])
            i += 1
        else:
            out.append(b[j])
            j += 1
    out.extend(a[i:])
    out.extend(b[j:])
    return out
