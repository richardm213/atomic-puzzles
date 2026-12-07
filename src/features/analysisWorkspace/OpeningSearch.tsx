import "./OpeningSearch.css";

import { faMagnifyingGlass } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useQuery } from "@tanstack/react-query";
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { getSupabaseClient } from "../../lib/supabase/client";
import { fetchAllSupabaseRows } from "../../lib/supabase/rows";
import type { AtomicOpeningRow } from "../../lib/supabase/types";

const fetchOpenings = (): Promise<AtomicOpeningRow[]> =>
  fetchAllSupabaseRows("atomic_opening_catalog", () =>
    getSupabaseClient()
      .from("atomic_opening_catalog")
      .select("id,name,fen,moves,san,games")
      .order("games", { ascending: false })
      .order("name")
      .order("id"),
  );

const normalize = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[+#]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export const OpeningSearch = ({
  onSelect,
  disabled,
}: {
  onSelect: (opening: AtomicOpeningRow) => void;
  disabled?: boolean;
}) => {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [active, setActive] = useState(-1);
  const open = anchor !== null && !disabled;
  const openings = useQuery({
    queryKey: ["atomic-opening-catalog"],
    queryFn: fetchOpenings,
    enabled: open,
    staleTime: 30 * 60_000,
  });
  const results = useMemo(() => {
    const query = normalize(value);
    const words = query.split(" ");
    const ranked = (openings.data ?? []).flatMap((row) => {
      const name = normalize(row.name);
      const searchable = normalize([row.name, ...row.san, ...row.moves].join(" "));
      if (!words.every((word) => searchable.includes(word))) return [];
      return [{ row, rank: name === query ? 0 : name.startsWith(query) ? 1 : 2 }];
    });
    return ranked
      .sort((a, b) => a.rank - b.rank)
      .slice(0, 10)
      .map(({ row }) => row);
  }, [openings.data, value]);

  const measure = () => setAnchor(inputRef.current?.getBoundingClientRect() ?? null);
  useEffect(() => {
    if (!open) return;
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open]);

  const select = (opening: AtomicOpeningRow) => {
    onSelect(opening);
    setValue("");
    setActive(-1);
    setAnchor(null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      if (!open) return;
      setAnchor(null);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!open) measure();
      const last = results.length - 1;
      if (last >= 0) {
        const next =
          event.key === "ArrowDown"
            ? (active + 1) % results.length
            : active <= 0
              ? last
              : active - 1;
        setActive(next);
        document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
      }
    } else if (event.key === "Enter" && open) {
      const opening = results[active] ?? results[0];
      if (!opening) return;
      select(opening);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  const above = anchor && window.innerHeight - anchor.bottom < 250 && anchor.top > 250;
  return (
    <div className="openingSearch">
      <FontAwesomeIcon icon={faMagnifyingGlass} aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        role="combobox"
        aria-label="Search openings"
        aria-controls={open ? listId : undefined}
        aria-expanded={open}
        aria-autocomplete="list"
        aria-activedescendant={open && results[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        disabled={disabled}
        placeholder="Openings"
        value={value}
        onFocus={measure}
        onClick={() => {
          if (!open) measure();
        }}
        onBlur={() => setAnchor(null)}
        onChange={(event) => {
          setValue(event.target.value);
          setActive(-1);
          if (!open) measure();
        }}
        onKeyDown={onKeyDown}
      />
      {open && anchor
        ? createPortal(
            <div
              className="openingSearchDropdown"
              style={{
                left: Math.max(8, Math.min(anchor.left, window.innerWidth - 310)),
                ...(above
                  ? { bottom: window.innerHeight - anchor.top + 4 }
                  : { top: anchor.bottom + 4 }),
              }}
            >
              <div id={listId} role="listbox" aria-label="Openings">
                {results.map((row, index) => (
                  <div
                    key={row.id}
                    id={`${listId}-${index}`}
                    role="option"
                    aria-selected={index === active}
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={() => select(row)}
                  >
                    <strong>{row.name}</strong>
                    <small>
                      {row.san
                        .map((move, index) => (index % 2 ? move : `${index / 2 + 1}. ${move}`))
                        .join(" ")}
                    </small>
                  </div>
                ))}
              </div>
              {results.length === 0 ? (
                <p role="status">
                  {openings.isError
                    ? "Could not load openings."
                    : openings.isPending
                      ? "Loading openings…"
                      : "No matching openings."}
                </p>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
};
