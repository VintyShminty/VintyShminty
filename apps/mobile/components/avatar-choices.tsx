import { AVATAR_PRESET_IDS, type AvatarPresetId, avatarPresetPath } from "@vinty/shared";
import { Image } from "expo-image";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";
import { API_URL } from "@/lib/config";
import { cn } from "@/lib/utils";

const SIZE = 68;

/** The address of an illustrated avatar (D-070), served by our own server. */
export function presetAvatarUri(id: AvatarPresetId): string {
  return `${API_URL}${avatarPresetPath(id)}`;
}

/** The 16 illustrated avatars as a grid of round buttons. The chosen one gets a cobalt ring. */
export function AvatarChoices({
  selected,
  onSelect,
}: {
  selected: AvatarPresetId | null;
  onSelect: (id: AvatarPresetId) => void;
}) {
  const { t } = useTranslation();
  return (
    <View className="flex-row flex-wrap gap-y-md" role="radiogroup">
      {AVATAR_PRESET_IDS.map((id, index) => {
        const on = id === selected;
        return (
          // Four to a row, so the 16 make an even square.
          <View key={id} className="w-1/4 items-center">
            <Pressable
              onPress={() => onSelect(id)}
              role="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={t("onboarding.photo.character", { number: index + 1 })}
              hitSlop={4}
              className={cn("rounded-full border-2 p-0.5", on ? "border-primary" : "border-transparent")}
            >
              <Image
                source={{ uri: presetAvatarUri(id) }}
                style={{ width: SIZE, height: SIZE, borderRadius: SIZE / 2 }}
                contentFit="cover"
                transition={150}
                accessibilityIgnoresInvertColors
              />
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}
