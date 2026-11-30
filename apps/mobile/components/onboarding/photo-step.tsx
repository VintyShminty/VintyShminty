import { useQuery } from "@tanstack/react-query";
import { type AvatarPresetId, presetAvatarKey, presetIdFromUrl } from "@vinty/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { AvatarChoices, presetAvatarUri } from "@/components/avatar-choices";
import { Avatar } from "@/components/ui/avatar";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { ScreenScroll } from "@/components/ui/screen";
import { Text } from "@/components/ui/text";
import { describeApiError } from "@/lib/auth-errors";
import { meQuery, useUpdateProfile } from "@/lib/queries";
import { pickAvatar, uploadAvatar } from "@/lib/upload";

type Choice = { kind: "photo"; uri: string; key: string } | { kind: "preset"; id: AvatarPresetId };

/**
 * Onboarding, profile picture (D-070): upload a photo or choose one of the illustrations. Skipping keeps the
 * illustration picked for the account, so nobody is left with an empty circle.
 */
export function PhotoStep({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const { data: me } = useQuery(meQuery());
  const update = useUpdateProfile();
  const [choice, setChoice] = useState<Choice | null>(null);
  const [uploading, setUploading] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  const current = me?.profile.avatarUrl ?? null;
  const shown =
    choice?.kind === "photo" ? choice.uri : choice?.kind === "preset" ? presetAvatarUri(choice.id) : current;
  const selectedPreset = choice ? (choice.kind === "preset" ? choice.id : null) : presetIdFromUrl(current);

  const upload = async () => {
    setBanner(null);
    const picked = await pickAvatar();
    if (picked.status === "denied") {
      setBanner(t("editProfile.photosDenied"));
      return;
    }
    if (picked.status !== "picked") return;
    setUploading(true);
    try {
      const result = await uploadAvatar(picked.uri);
      setChoice({ kind: "photo", uri: picked.uri, key: result.key });
    } catch (err) {
      if (__DEV__) console.warn("Avatar upload failed:", err);
      setBanner(t("editProfile.uploadFailed"));
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    if (!choice) return onDone();
    setBanner(null);
    try {
      await update.mutateAsync({
        avatarKey: choice.kind === "photo" ? choice.key : presetAvatarKey(choice.id),
      });
      onDone();
    } catch (err) {
      setBanner(t(describeApiError(err).key));
    }
  };

  return (
    <>
      <ScreenScroll>
        <Text variant="title" className="mt-lg" accessibilityRole="header">
          {t("onboarding.photo.title")}
        </Text>
        <Text variant="subtitle" className="mb-xl mt-sm">
          {t("onboarding.photo.subtitle")}
        </Text>
        {banner ? (
          <Banner variant="error" className="mb-lg">
            {banner}
          </Banner>
        ) : null}
        <View className="items-center gap-lg">
          <Avatar uri={shown} name={me?.username ?? me?.name} size={120} />
          <Button variant="outline" loading={uploading} onPress={upload} className="self-stretch">
            <Text>{uploading ? t("editProfile.uploading") : t("onboarding.photo.upload")}</Text>
          </Button>
        </View>
        <Banner className="mt-lg">{t("onboarding.photo.tip")}</Banner>
        <Text variant="sectionLabel" className="mb-md mt-xl">
          {t("onboarding.photo.orCharacter")}
        </Text>
        <AvatarChoices selected={selectedPreset} onSelect={(id) => setChoice({ kind: "preset", id })} />
      </ScreenScroll>
      <View className="px-lg pb-md">
        <Button size="lg" loading={update.isPending} disabled={uploading} onPress={save}>
          <Text>{t("onboarding.continue")}</Text>
        </Button>
      </View>
    </>
  );
}
