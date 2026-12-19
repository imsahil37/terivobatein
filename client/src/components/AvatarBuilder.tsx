import { useState } from 'react';
import { AVATAR_OPTIONS, randomAvatar, type AvatarConfig } from '@terivobatein/shared';
import { AvatarSvg } from './AvatarSvg';

interface AvatarBuilderProps {
  avatar: AvatarConfig;
  onChange: (avatar: AvatarConfig) => void;
}

function cycle<T>(items: readonly T[], current: T, delta: number): T {
  const idx = items.indexOf(current);
  const next = (idx + delta + items.length) % items.length;
  return items[next] as T;
}

function formatLabel(value: string): string {
  return value.replace(/-/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function AvatarBuilder({ avatar, onChange }: AvatarBuilderProps) {
  const [pop, setPop] = useState(false);

  function triggerChange(next: AvatarConfig) {
    onChange(next);
    setPop(false);
    window.requestAnimationFrame(() => setPop(true));
  }

  return (
    <div className="avatar-builder" data-testid="avatar-builder">
      <div className="avatar-preview-wrap">
        <div
          className={`avatar-preview-circle ${pop ? 'is-pop' : ''}`}
          onAnimationEnd={() => setPop(false)}
        >
          <AvatarSvg avatar={avatar} size={96} />
        </div>
        <button
          type="button"
          className="btn btn-subtle btn-sm"
          data-testid="avatar-random-btn"
          onClick={() => triggerChange(randomAvatar())}
        >
          Random
        </button>
      </div>

      <div className="avatar-controls">
        <div className="color-swatches" role="group" aria-label="Avatar color">
          {AVATAR_OPTIONS.colors.map((color) => (
            <button
              key={color}
              type="button"
              className={`swatch ${avatar.color === color ? 'is-active' : ''}`}
              style={{ backgroundColor: color }}
              aria-label={`Select color ${color}`}
              onClick={() => triggerChange({ ...avatar, color })}
            />
          ))}
        </div>

        <div className="stepper-grid">
          <div className="stepper-row">
            <span className="stepper-label">Eyes</span>
            <div className="stepper-ctrl">
              <button
                type="button"
                className="stepper-btn"
                aria-label="Previous eyes"
                onClick={() =>
                  triggerChange({ ...avatar, eyes: cycle(AVATAR_OPTIONS.eyes, avatar.eyes, -1) })
                }
              >
                ‹
              </button>
              <span className="stepper-value" data-testid="avatar-eyes-value">
                {formatLabel(avatar.eyes)}
              </span>
              <button
                type="button"
                className="stepper-btn"
                aria-label="Next eyes"
                data-testid="avatar-eyes-next"
                onClick={() =>
                  triggerChange({ ...avatar, eyes: cycle(AVATAR_OPTIONS.eyes, avatar.eyes, 1) })
                }
              >
                ›
              </button>
            </div>
          </div>

          <div className="stepper-row">
            <span className="stepper-label">Mouth</span>
            <div className="stepper-ctrl">
              <button
                type="button"
                className="stepper-btn"
                aria-label="Previous mouth"
                onClick={() =>
                  triggerChange({ ...avatar, mouth: cycle(AVATAR_OPTIONS.mouths, avatar.mouth, -1) })
                }
              >
                ‹
              </button>
              <span className="stepper-value" data-testid="avatar-mouth-value">
                {formatLabel(avatar.mouth)}
              </span>
              <button
                type="button"
                className="stepper-btn"
                aria-label="Next mouth"
                onClick={() =>
                  triggerChange({ ...avatar, mouth: cycle(AVATAR_OPTIONS.mouths, avatar.mouth, 1) })
                }
              >
                ›
              </button>
            </div>
          </div>

          <div className="stepper-row">
            <span className="stepper-label">Gear</span>
            <div className="stepper-ctrl">
              <button
                type="button"
                className="stepper-btn"
                aria-label="Previous accessory"
                onClick={() =>
                  triggerChange({
                    ...avatar,
                    accessory: cycle(AVATAR_OPTIONS.accessories, avatar.accessory, -1),
                  })
                }
              >
                ‹
              </button>
              <span className="stepper-value" data-testid="avatar-accessory-value">
                {formatLabel(avatar.accessory)}
              </span>
              <button
                type="button"
                className="stepper-btn"
                aria-label="Next accessory"
                onClick={() =>
                  triggerChange({
                    ...avatar,
                    accessory: cycle(AVATAR_OPTIONS.accessories, avatar.accessory, 1),
                  })
                }
              >
                ›
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
