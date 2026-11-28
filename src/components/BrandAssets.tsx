import React from 'react';

interface AppIconProps {
  className?: string;
  size?: number;
}

export const AppIcon: React.FC<AppIconProps> = ({className = 'w-8 h-8', size}) => (
  <img
    src="/assets/aistudio/image_7f19e361.png"
    alt="ESCRITOSIA Icon"
    className={`object-cover rounded-xl shadow-sm ${className}`}
    {...(size ? {width: size, height: size} : {})}
  />
);

interface AppLogotypeProps {
  className?: string;
}

export const AppLogotype: React.FC<AppLogotypeProps> = ({className = 'max-w-md w-full'}) => (
  <div className={`overflow-hidden rounded-2xl shadow-md border border-[#B49A78]/30 bg-[#F7F2E8] ${className}`}>
    <img
      src="/assets/aistudio/image_21d1da19.png"
      alt="ESCRITOSIA Logotipo - Un espacio para escribir despacio"
      className="w-full h-auto object-cover"
    />
  </div>
);
