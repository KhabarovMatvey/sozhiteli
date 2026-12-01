import { avatarTone as toneOf, initials, profilePhotoSize, profilePhotoUri } from '@sozhiteli/api-client';
import Image from 'next/image';

export { initials };

/** Класс цвета фона (tone-0 … tone-7 в globals.css) для пользователя. */
export function avatarTone(id: string): string {
  return `tone-${toneOf(id)}`;
}

export function ProfileImage({ photo, className }: { photo: string; className: string }) {
  return (
    <Image
      src={profilePhotoUri(photo)}
      width={profilePhotoSize}
      height={profilePhotoSize}
      className={className}
      alt=""
      unoptimized
    />
  );
}

export function Avatar({
  id,
  name,
  size = 'm',
  photo,
}: {
  id: string;
  name: string;
  size?: 'm' | 'l';
  photo?: string;
}) {
  return (
    <span className={`avatar avatar-${size} ${avatarTone(id)}`} aria-hidden="true">
      {photo ? <ProfileImage photo={photo} className="profile-image" /> : initials(name)}
    </span>
  );
}
