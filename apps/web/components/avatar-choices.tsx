"use client";

import { AVATAR_PRESET_IDS, type AvatarPresetId, avatarPresetPath } from "@vinty/shared";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

/** The 16 illustrated avatars (D-070) as round radio buttons, like the app. The chosen one gets a cobalt ring. */
export function AvatarChoices({
  selected,
  onSelect,
}: {
  selected: AvatarPresetId | null;
  onSelect: (id: AvatarPresetId) => void;
}) {
  const { t } = useTranslation();
  return (
    <fieldset className="grid grid-cols-4 gap-md border-0 p-0 sm:grid-cols-8">
      <legend className="col-span-full mb-md text-section-label font-semibold uppercase text-text-3">
        {t("onboarding.photo.orCharacter")}
      </legend>
      {AVATAR_PRESET_IDS.map((id, index) => {
        const on = id === selected;
        return (
          <label
            key={id}
            className={cn(
              "aspect-square cursor-pointer rounded-full border-2 p-0.5 focus-within:outline focus-within:outline-2 focus-within:outline-primary",
              on ? "border-primary" : "border-transparent hover:border-border",
            )}
          >
            <input
              type="radio"
              name="avatar-choice"
              checked={on}
              onChange={() => onSelect(id)}
              aria-label={t("onboarding.photo.character", { number: index + 1 })}
              className="sr-only"
            />
            {/* biome-ignore lint/performance/noImgElement: small fixed pictures from our server, nothing to optimise */}
            <img
              src={avatarPresetPath(id)}
              alt=""
              width={64}
              height={64}
              className="h-full w-full rounded-full"
            />
          </label>
        );
      })}
    </fieldset>
  );
}
