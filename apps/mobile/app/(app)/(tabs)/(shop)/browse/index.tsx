import { useQuery } from "@tanstack/react-query";
import { recallSide, rememberSide } from "@vinty/shared";
import { useRouter, useScrollToTop } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CategoryRow } from "@/components/category-row";
import { PhotoTile } from "@/components/photo-tile";
import { SearchBar } from "@/components/search-bar";
import { Chip } from "@/components/ui/chip";
import { Screen } from "@/components/ui/screen";
import { Text } from "@/components/ui/text";
import { authClient } from "@/lib/auth-client";
import { useTileCovers } from "@/lib/browse-covers";
import { type BrowseGender, restFor, type SideTile, tilesFor } from "@/lib/browse-tiles";
import { categoryIcon } from "@/lib/category-icons";
import { shopsForQuery } from "@/lib/feed-queries";
import { useLocalName, useReference } from "@/lib/reference";
import { readPref, writePref } from "@/lib/secure-prefs";

const GENDER_PREF = "browse.gender";

/** The side this person chose last on this phone, or null when nothing of theirs is remembered. */
const savedGender = (userId: string | null): BrowseGender | null => {
  const saved = recallSide(readPref(GENDER_PREF), userId);
  return saved === "women" || saved === "men" ? saved : null;
};

/** Rows of two tiles with their covers. A single tile keeps its half width. */
function TileGrid({
  tiles,
  covers,
  onOpen,
}: {
  tiles: SideTile[];
  covers: (string | undefined)[];
  onOpen: (tile: SideTile) => void;
}) {
  const { t } = useTranslation();
  const rows: number[][] = [];
  for (let i = 0; i < tiles.length; i += 2) rows.push(i + 1 < tiles.length ? [i, i + 1] : [i]);
  return (
    <>
      {rows.map((row) => (
        <View key={tiles[row[0] as number]?.key} className="flex-row gap-md">
          {row.map((i) => {
            const tile = tiles[i] as SideTile;
            return (
              <PhotoTile
                key={tile.key}
                label={t(`browse.tiles.${tile.key}`)}
                photo={tile.photo}
                imageUrl={covers[i]}
                onPress={() => onOpen(tile)}
                className="aspect-[4/5] flex-1"
              />
            );
          })}
          {row.length === 1 ? <View className="flex-1" /> : null}
        </View>
      ))}
    </>
  );
}

/**
 * The Browse tab: the search bar, a Women and Men switch (Men first for an account that shops only for men) and every category of that side as photo tiles, the main ten
 * first, each showing the newest listing's cover (stock photo until it arrives). No More on a phone: the screen scrolls,
 * so everything is simply there (D-055). Under the grid the whole category list follows as rows, on the same page (D-059).
 */
export default function Browse() {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const name = useLocalName();
  const categories = useReference().data?.categories ?? [];
  // Tapping the Browse tab again scrolls back to the top.
  const scrollRef = useRef<ScrollView>(null);
  useScrollToTop(scrollRef);

  // Men comes first when the account shops only for men, and is the side shown until a choice is remembered (D-065).
  const picks = useQuery(shopsForQuery()).data?.shopsFor ?? [];
  const menFirst = picks.includes("men") && !picks.includes("women");
  const genders: BrowseGender[] = menFirst ? ["men", "women"] : ["women", "men"];
  // Someone else's last tap on this phone does not count.
  const me = authClient.useSession().data?.user.id ?? null;
  const [chosen, setChosen] = useState<BrowseGender | null>(null);
  const remembered = useMemo(() => savedGender(me), [me]);
  const gender = chosen ?? remembered ?? genders[0] ?? "women";
  const tiles = useMemo(() => tilesFor(gender), [gender]);
  const rest = useMemo(() => restFor(gender), [gender]);
  // The main ten first, then the rest, in one list so covers never repeat.
  const all = useMemo(() => [...tiles, ...rest], [tiles, rest]);
  const covers = useTileCovers(gender, all, true);

  const choose = useCallback(
    (next: BrowseGender) => {
      setChosen(next);
      writePref(GENDER_PREF, rememberSide(me, next));
    },
    [me],
  );
  const open = (tile: SideTile) =>
    router.push({
      pathname: "/browse/tile",
      params: tile.group ? { tile: tile.key, group: tile.group } : { tile: tile.key },
    });

  return (
    <Screen bottomInset={false}>
      <ScrollView
        ref={scrollRef}
        contentContainerClassName="gap-md px-lg pt-sm"
        contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <Text variant="heading" accessibilityRole="header" className="pb-xs">
          {t("tabs.browse")}
        </Text>
        <SearchBar />
        <View className="flex-row gap-sm">
          {genders.map((g) => (
            <Chip key={g} label={t(`browse.groups.${g}`)} selected={gender === g} onPress={() => choose(g)} />
          ))}
        </View>
        <TileGrid tiles={all} covers={covers} onOpen={open} />
        {categories.length > 0 ? (
          <View className="-mx-lg pt-lg">
            <Text variant="sectionLabel" className="px-lg pb-sm" accessibilityRole="header">
              {t("browse.allCategories")}
            </Text>
            {categories.map((category) => (
              <CategoryRow
                key={category.id}
                kind="branch"
                label={name(category.name)}
                icon={categoryIcon(category.icon, category.slug)}
                onPress={() =>
                  router.push({ pathname: "/browse/category", params: { parent: category.id, depth: "1" } })
                }
              />
            ))}
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
