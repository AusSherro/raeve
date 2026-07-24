import {
  registerDecorator,
  ValidationArguments,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

export function Match(property: string, validationOptions?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      target: object.constructor,
      propertyName,
      options: validationOptions,
      constraints: [property],
      validator: MatchConstraint,
    });
  };
}

@ValidatorConstraint({ name: 'Match' })
export class MatchConstraint implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments): boolean {
    const constraints: unknown = args.constraints;
    if (!Array.isArray(constraints)) return false;
    const relatedPropertyName: unknown = constraints[0];
    if (typeof relatedPropertyName !== 'string') return false;

    const target: unknown = args.object;
    if (typeof target !== 'object' || target == null) return false;
    const relatedValue = (target as Record<string, unknown>)[
      relatedPropertyName
    ];
    return value === relatedValue;
  }
}
